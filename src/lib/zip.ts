// A small zip writer and reader for backups. Photos are already compressed, so files are stored as they are, and
// reading goes through Blob.slice: a large archive is never held in memory.

export type ZipFile = { name: string; read(): Promise<Blob> };

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const MAX_SIZE = 0xfffffffe;
const MAX_FILES = 0xfffe;
const UTF8_NAMES = 0x0800;
// 1 January 1980, the earliest date a zip can hold. The real dates are in the entries.
const DOS_DATE = 0x0021;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
	let value = index;
	for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
	return value;
});

function crc32(bytes: Uint8Array) {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

export async function createZip(files: AsyncIterable<{ name: string; data: Blob }>): Promise<Blob> {
	const parts: BlobPart[] = [];
	const directory: BlobPart[] = [];
	let offset = 0;
	let directorySize = 0;
	let count = 0;
	for await (const { name, data } of files) {
		const nameBytes = new TextEncoder().encode(name);
		const crc = crc32(await bytesOf(data));
		const header = new DataView(new ArrayBuffer(30));
		header.setUint32(0, LOCAL, true);
		header.setUint16(4, 20, true);
		header.setUint16(6, UTF8_NAMES, true);
		header.setUint16(12, DOS_DATE, true);
		header.setUint32(14, crc, true);
		header.setUint32(18, data.size, true);
		header.setUint32(22, data.size, true);
		header.setUint16(26, nameBytes.length, true);
		const central = new DataView(new ArrayBuffer(46));
		central.setUint32(0, CENTRAL, true);
		central.setUint16(4, 20, true);
		central.setUint16(6, 20, true);
		central.setUint16(8, UTF8_NAMES, true);
		central.setUint16(14, DOS_DATE, true);
		central.setUint32(16, crc, true);
		central.setUint32(20, data.size, true);
		central.setUint32(24, data.size, true);
		central.setUint16(28, nameBytes.length, true);
		central.setUint32(42, offset, true);
		parts.push(header.buffer as ArrayBuffer, nameBytes, data);
		directory.push(central.buffer as ArrayBuffer, nameBytes);
		offset += 30 + nameBytes.length + data.size;
		directorySize += 46 + nameBytes.length;
		count += 1;
		if (offset + directorySize > MAX_SIZE || count > MAX_FILES) throw new Error('The backup is too large for one zip file');
	}
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, END, true);
	end.setUint16(8, count, true);
	end.setUint16(10, count, true);
	end.setUint32(12, directorySize, true);
	end.setUint32(16, offset, true);
	return new Blob([...parts, ...directory, end.buffer as ArrayBuffer], { type: 'application/zip' });
}

export async function isZip(file: Blob) {
	return file.size >= 22 && (await viewOf(file.slice(0, 4))).getUint32(0, true) === LOCAL;
}

/** Also reads zips made by other programs, so a backup that was unpacked and packed again still works. */
export async function readZip(file: Blob): Promise<ZipFile[]> {
	const tailStart = Math.max(0, file.size - 22 - 0xffff);
	const tail = await viewOf(file.slice(tailStart));
	let end = tail.byteLength - 22;
	while (end >= 0 && tail.getUint32(end, true) !== END) end -= 1;
	if (end < 0) throw new Error('Not a complete zip file');
	const count = tail.getUint16(end + 10, true);
	const directorySize = tail.getUint32(end + 12, true);
	const directoryStart = tail.getUint32(end + 16, true);
	const directory = await viewOf(file.slice(directoryStart, directoryStart + directorySize));
	const files: ZipFile[] = [];
	let position = 0;
	for (let index = 0; index < count; index += 1) {
		if (directory.getUint32(position, true) !== CENTRAL) throw new Error('Damaged zip file');
		const method = directory.getUint16(position + 10, true);
		const crc = directory.getUint32(position + 16, true);
		const packedSize = directory.getUint32(position + 20, true);
		const nameLength = directory.getUint16(position + 28, true);
		const start = directory.getUint32(position + 42, true);
		const name = new TextDecoder().decode(new Uint8Array(directory.buffer, position + 46, nameLength));
		position += 46 + nameLength + directory.getUint16(position + 30, true) + directory.getUint16(position + 32, true);
		if (name.endsWith('/')) continue;
		files.push({
			name,
			async read() {
				const local = await viewOf(file.slice(start, start + 30));
				const dataStart = start + 30 + local.getUint16(26, true) + local.getUint16(28, true);
				const packed = file.slice(dataStart, dataStart + packedSize);
				if (method !== 0 && method !== 8) throw new Error(`Cannot unpack ${name}`);
				const data = method === 0 ? packed : await new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
				if (crc32(await bytesOf(data)) !== crc) throw new Error(`${name} is damaged`);
				return data;
			}
		});
	}
	return files;
}
