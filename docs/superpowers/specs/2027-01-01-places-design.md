# Places: save a shop on a walk and find it again

Status: waiting for Bjarne's approval

## Why

You walk through a new city, see an interesting shop, and want to get back to it later. Afterwards you remember
the city and roughly what the shop was, but not the street. In a place like El Born, that is the part that matters.

So you supply the city and the description. Trace supplies the position and a photo to recognise the front by.

**It works if** you can save a shop in a few seconds without stopping for long, and weeks later stand in the
city, find it in the list and walk to it.

**It fails if** saving is slow enough that you stop doing it, a position is silently missing or wrong, or photos
are lost because the backup could not hold them.

## What you decided

- Trace reads the phone's position when you take the photo in Trace.
- You find places again in a list by city.
- No Google Calendar or Tasks.

## Approaches considered

| Approach | Tradeoff | Outcome |
|---|---|---|
| **List by city**, nearest first, pin opens in Google Maps | No overview of all places on a map | **Chosen.** You remember what the shop was, not where |
| Map inside Trace | More to build, needs a connection, tells a map provider where you look | Can be added later with the same data |
| Read the position from the photo file | Android may remove it before a web page gets the file | Rejected as the main method |

## Step 1: make the data safe

Photos make a lost phone or a bad restore cost more, so this comes first.

**Backup**
- Export makes one `.zip` file with all entries, command words and photos. Old `.json` backups can still be restored.
- Anything Trace can export, it can restore. The fixed 5 MB limit goes away.
- Every entry gets a "last changed" time. On restore the newest version wins; if they are equal, the phone wins.
- As today, restore never deletes anything, and entries you have deleted since the backup come back.
- Every field is checked. A damaged entry is skipped and counted, and the rest is restored.
- The export screen says that the file holds your photos and positions and is not encrypted.

**Ask Trace**
- It stops answering "Yes". It shows what you wrote: *You noted today at 10:00: "Jeg har ikke taget min medicin".*
  Then a "not" in the sentence cannot be misread.
- Open reminders and future plans never count as done. They are shown as plans.
- Short words no longer match longer ones ("med" and "medicin").
- If only some of the words match, it says it found nothing certain and shows the closest entries.

**Other confirmed bugs**
- Closing the capture sheet always turns the microphone off, also while permission is pending.
- Without a connection, speech recognition stops and offers typing instead of retrying.
- "Reinterpret" reads dates from the day of capture.
- Each back gesture closes one sheet, and only the last one leaves the app.

**Clean-up:** remove Supabase, the unused audio recorder and `adapter-auto`, update dependencies, and run tests,
type check and build on every push.

## Step 2: save a place on a walk

```
[ Speak ]  [ Type ]  [ Place ]
                         |
                    camera opens
                         |
[photo]  What is it?
         Butik med keramik, blå facade
         Position found, about 15 m
         [ + Photo ]             [ Save ]
```

- **Place** is a third way to capture, and a shortcut on the home-screen icon. It is always saved as a place, so
  nothing depends on Trace guessing the category.
- You can add several photos, for example the front and the street sign. You can also save without a photo.
- A photo or a few words is enough. Without words, the title is "Place" and the time.
- Trace starts reading the position when you tap Place, and keeps the best reading for up to 20 seconds after the
  photo. A later reading counts for less, because you may have walked on.
- **Saving never waits for the position.** The entry is saved, and the position is added when it arrives. If it
  does not arrive, the place is marked "No position", and you can write the street or try again.
- Places you speak or type also get the position automatically. You can remove it before saving.
- Shop words such as butik, shop, galleri, boghandel and market count as places when you speak or type freely.
- Photos are scaled down to about 1600 pixels, saved without hidden photo data, and stored on the phone only.
- If storage is full, the text and position are still saved, and Trace says that the photo was not.
- Deleting a place deletes its photos once the undo period is over.

## Step 3: find it again

```
Places
Barcelona · 14            [ keramik      ]

[photo]  Butik med keramik, blå facade
         180 m away · seen 12 May · ±20 m
         [ Walk there ]   [ Details ]
```

- **Places** becomes a fourth tab. You choose a city, then scroll the photos or search. Search covers the
  description, street and city.
- If Trace may read your position, it opens the city you are in and shows the nearest first. Otherwise it shows the
  newest first. Distance is a straight line.
- **Walk there** opens walking directions to the exact pin in Google Maps. Places without a position offer a Maps
  search on description, street and city instead.
- The city is worked out on the phone from a built-in list, so your position is not sent anywhere. You can correct
  it. Renaming a city ("Copenhagen" to "København") renames it for all its places, also later ones.
- Places without a city are listed under "No city yet".
- Existing places with a position get a city automatically.
- "Hvor var butikken med keramik?" is understood as a question, and the answer has the same Walk there button.

## Not included

- A map inside Trace, sync, login and alerts.
- Photos on other kinds of entries, and photos picked from the gallery.
- Rewriting the free-text interpretation. Its other misreadings are a separate job.

## For the builder

- **Photos** live in their own IndexedDB store (database version 2), as blobs keyed by photo ID. Entries hold only
  the IDs, so lists stay light. Load images only when they are close to being visible.
- **Zip:** `fflate` (MIT). Photos are already compressed, so store them as they are. Avoid holding the whole archive
  in memory.
- **Best position:** choose the reading with the lowest *accuracy in metres + 1.4 × seconds since the photo*.
  Do not accept a cached reading.
- **City:** GeoNames places with at least 15,000 people, leaving out `PPLX` (city districts). Choose the lowest
  *distance / √population*. A trial got 22 of 22 known spots right, where "nearest" failed on several. About 280 KB
  compressed; load it only when needed, and cache it for offline use. Show "No city yet" when the nearest candidate
  is more than 50 km away. Credit GeoNames (CC BY) in Settings.
- **Structure:** move backup, speech recording, position and the Places screens out of `+page.svelte` as each step
  touches them. Do not split the rest as part of this work.
- **Tests:** every bug in step 1 gets a test that fails first. Camera, position and offline flows are tested in
  Chromium with simulated hardware.

## Must be tested on your phone

I cannot test these here, and two of them could change step 2:

1. Does the position keep updating while the camera app is open?
2. Does Trace survive if Android closes it to make room for the camera? If not, the camera has to be built into
   Trace, which costs some photo quality and more work.
3. How accurate is the position in narrow streets?

The first thing built in step 2 is therefore a small test page for your phone.

## Calls I made that you should check

1. Ask Trace quotes what you wrote instead of answering yes or no.
2. Supabase is removed.
3. Spoken and typed places also get the position automatically.
4. Places gets its own tab.
5. Photos from the gallery are left out for now, because their position is uncertain.
