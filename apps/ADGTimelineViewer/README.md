# ADWaypoint — Your Timeline Viewer

A static, browser-based viewer for Google Maps Timeline exports. Timeline files are parsed locally and are never uploaded. The app loads its map library and fonts from public CDNs and fetches map data from [OpenFreeMap](https://openfreemap.org/), using OpenStreetMap data. If you explicitly choose to find missing place names or add city labels, selected visit coordinates or up to 30 sampled route coordinates are sent to [Photon](https://photon.komoot.io/) for reverse geocoding; results are cached in your browser.

The app's **Privacy & terms** notice is also available in the page footer. In brief, timeline files and headshots are processed in the browser, while map/font/library providers receive ordinary network requests and Photon receives coordinates only when a user explicitly starts a lookup. The app is provided free and “as is,” is not a backup service, and does not limit rights or liabilities that cannot legally be excluded.

Photon's server software is licensed under Apache-2.0 (not MIT); the public API has separate fair-use terms and no availability guarantee. Photon uses OpenStreetMap data, which is licensed under ODbL. The app limits lookups to 50 unique places per click and sends no more than one request per second.


## Run locally

Open `index.html` in a modern browser, or serve this directory with any static web server.

## Publish with GitHub Pages

Publish `index.html`, `app.js`, `styles.css`, and `og-preview.png` to GitHub Pages. Timeline JSON files are ignored by Git and must not be included in the Pages artifact.

1. Push the app files to the repository's `main` branch. Do not force-add or commit your personal Timeline exports.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The workflow deploys on each push to `main`. If your default branch has another name, update the branch in `.github/workflows/pages.yml`.
5. Once the **Deploy ADWaypoint to GitHub Pages** workflow succeeds, open the URL shown under **Settings → Pages**.

The workflow deliberately stages only the app assets, and the app uses relative paths so it works at a project-page URL.

## Supported exports

- Google Takeout `Records.json` with E7 coordinates and timestamps.
- Semantic Location History `timelineObjects` with `placeVisit` and `activitySegment`.
- Newer Google Maps timeline JSON files with `semanticSegments`, visits, activities, and timeline paths.
- Multiple JSON files can be loaded and combined. Duplicate items are removed.

Choose timeline files or **Try Demo Trip** to see a sample coastal route without uploading anything. The demo begins playing automatically; upload your own export to replace it. Pick dates in the calendar or choose **My [year] Recap** for client-side distance, days explored, unique places, cities found from cached lookups, and most active month. Choose a playback animation from the map toolbar: **Full route** fits the whole selected range before playback and keeps the map fixed while the car moves; **Follow car** uses dynamic zoom, and **Regional view** keeps multiple states visible. Full route is the default. Activity lines draw progressively, and place/location dots appear as playback reaches them. Use **Find city names** to explicitly request up to 30 Photon lookups; selected route coordinates are sent only after that opt-in and results remain cached in this browser until you use **Clear data**. Pause, scrub, or change playback speed with the controls on the map. Imported timeline data is cleared when you close or refresh the tab.

Use **Map view** to switch between the OpenFreeMap street map and Esri satellite imagery; labels and timeline overlays remain visible, and the satellite provider attribution appears while imagery is selected. Map tiles are requested directly from their providers. Use **Map format** to preview a phone (9:16), square (1:1), or laptop (16:9) map. Phone browsers default to Phone, and desktop browsers default to Laptop; changing the browser window size does not override your selection. Choose an export theme and optionally include a date or recap card. Phone exports place text in the Reels/Stories safe area and add a subtle **Made with ADWaypoint** watermark. **Download PNG**, **Record WebM**, and **Record MP4** are created locally; supported video formats depend on the browser. After generating a PNG or video, use **Share latest PNG/WebM/MP4 export** to send that generated file and your editable message/hashtags through the device share sheet. Choose a social app and confirm posting there; ADWaypoint does not post directly to social accounts or upload exports. Use **Copy caption** for a ready-to-post caption. **Add driver avatar** crops a selected headshot into a circle on the playback car; the photo stays in this tab and is included in exports. Use **Use default car** to remove it. Export files are never uploaded by ADWaypoint.
