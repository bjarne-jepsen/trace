// Photos have their own database, so the one that holds the entries never needs an upgrade.
const DATABASE_NAME = 'trace-photos';
const PHOTO_STORE = 'photos';

function openDatabase() {
	return new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open(DATABASE_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function inStore<Result>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<Result>) {
	const database = await openDatabase();
	try {
		return await new Promise<Result>((resolve, reject) => {
			const transaction = database.transaction(PHOTO_STORE, mode);
			const request = use(transaction.objectStore(PHOTO_STORE));
			transaction.oncomplete = () => resolve(request.result);
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
	} finally {
		database.close();
	}
}

export async function savePhoto(id: string, blob: Blob) {
	await inStore('readwrite', (store) => store.put({ id, blob }));
}

export async function getPhoto(id: string) {
	const record = await inStore<{ id: string; blob: Blob } | undefined>('readonly', (store) => store.get(id));
	return record?.blob;
}

export async function listPhotoIds() {
	return (await inStore('readonly', (store) => store.getAllKeys())) as string[];
}
