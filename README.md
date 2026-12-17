# MediFind 2.2 | Medicine Availability Tracker

This is an upgrade of [Alpha-Ram23/Medicine-tracker-webiste](https://github.com/Alpha-Ram23/Medicine-tracker-webiste) at revision `0db21fe8f4b10dd6a19b448aded40e1bb32e5c1a`. It keeps Express, the MongoDB medicines collection, the original catalogue and the partial-name search API. The interface now uses React, Tailwind CSS and Socket.IO.

**Before using Atlas, rotate the database credential from the old public repository.** It was present in the original server source. This package does not include it or connect to the old account. Only the built front end is served to browsers. Keep secrets out of Git and out of the public folder.

## Open the local demo

1. Install [Node.js](https://nodejs.org/) version 22.13 or later if needed. Version 24 was used in testing.
2. Extract the entire ZIP. On Windows, double-click `Start-Windows.cmd`. On other systems, open a terminal in the extracted folder and run `node demo.cjs`.
3. Open [MediFind](http://127.0.0.1:3000) if your browser did not open. Keep the terminal running. Press Ctrl+C to stop.

The packaged demo includes its dependencies and OCR language data. It works offline after Node is installed. Maps opens an external page. The launcher always uses local sample data and ignores database settings. Opening index.html alone will not start the server.

## Find nearby medical stores in Hyderabad

1. On **Find medicine**, allow the browser to use your location. The app shows up to three nearby mapped stores within 5 km, nearest first. Use the range selector for 1, 3, 5 or 10 km. **View all** opens the complete list within the selected radius and lets you filter by store or locality.
2. **Directions** opens Google Maps with the store as the destination. This takes an internet connection. Google Maps handles the starting point. Distances in MediFind are straight-line estimates. The browser may report a rough location, particularly on a laptop.
3. Tap the refresh icon after moving. Tap the location above the search box to switch areas or **Clear location**. If access is blocked, use **Choose area** for estimates from a locality centre. Browser location access requires localhost, loopback or HTTPS and may require location services in the device settings. Your coordinates stay in memory in the tab. MediFind does not save them or send them to its server.

The directory covers a 30 km radius around a central Hyderabad reference point. The 222 mapped entries are a partial snapshot from 16 December 2026. Locations, operating hours and stock are unverified. Check with the pharmacy before travelling. The sample inventory and reservations are separate from these map listings. For live availability, see **Connect verified inventory** below.

The complete adapted database is included in `hyderabad-pharmacies.json`. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The [Geofabrik Southern Zone extract](https://download.geofabrik.de/asia/india/southern-zone.html) was filtered for named pharmacies and locality centres. The directory uses points or approximate building centres, removes likely duplicates and supplies approximate nearby locality labels.

## Watch stock change in a minute

Search for **Metformin** and click **Start live demo** under the search box. An example sale or delivery runs immediately and then every five seconds for one minute. Open the same address in another browser tab to see the counts change together. Click **History** for the 12 most recent stock changes across all branches. Select any entry to find the product. Use **Stop demo** to finish early.

The simulator is optional. It changes the saved sample counts and skips expired listings, staff-created listings and pending pickups. It runs only on the local sample server. Starting it in one window also starts it in other connected windows. It is unavailable when MongoDB is configured.

## Try it in two windows

| Customer window | Staff window |
| --- | --- |
| Open a private window at the same address. Compare Paracetamol and choose **Notify when available** for Secunderabad. Open **Alerts**. | In the normal window, choose **Staff portal → Admin**. Search for Paracetamol, edit the Secunderabad row, and set free packs to 10. |
| Availability changes without reloading. Choose **Reserve for pickup**, confirm a quantity and open **My pickups**. | Choose **Pickup queue**. Click **Collect** and enter the code from the private window. |
| The status changes to collected. Make another reservation and cancel it to return the packs. | Inspect **Low or empty** and **Expiry alerts**. Sign out, then try the pharmacy role to see only Ram Medical Store in Kukatpally. |

A new demo contains **350 catalogue names** with **1,400 sample listings** across 54 example branches in 15 Hyderabad localities. This counts catalogue labels including original brands and other pharmacy products, not distinct active ingredients. The 310 additions use selected names from the [Indian National List of Essential Medicines 2022, alphabetical index](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadConsumer/nlem2022.pdf#page=86). The index numbers and normalized names are in catalogue.json. This source only provides the names. It does not supply stock, prices, retail eligibility or pharmacy locations. Prices, stock, expiry dates and distances are illustrative. Original strengths, contact numbers and purpose fields are omitted from the sample interface because the source data is unverified. Never import the sample file into a real pharmacy database or use it for medical decisions. The sample inventory links open Hyderabad localities. The separate nearby directory uses mapped pharmacy coordinates.

To keep a previous demo, stop the old server and copy its data folder into the new MediFind folder before first launch. The first launch backs up the old file, preserves user entries, reservations, alert subscriptions and edits, then appends new sample listings once. Existing data may differ from fresh-demo counts. Use the same browser and address for previous customer codes.

Local demo state is stored in `data/demo.json`. To reset, stop the server, rename that file, clear site data for the demo origin and restart. Opening a new browser profile creates a separate customer identity. Pickups are tied to an HTTP-only cookie. Clearing it loses access to old codes. Alert preferences stay in browser storage.

## Edit and run the source

Run these commands in the project folder. The first command downloads the locked packages.

```sh
npm ci
npm start
```

Restart after editing. To regenerate the standalone launcher and bundled assets after changes, run `npm run release`. The launcher uses its bundled copy of the code. Run only one local demo server per data folder.

| Entry point | Responsibility |
| --- | --- |
| server.js | Express routes, staff checks, Socket.IO updates and cleanup timer |
| catalogue.json and expansion.js | Reference names and deterministic demo branch assignments |
| src/Location.jsx, src/nearby.mjs and hyderabad-pharmacies.json | Browser permission, distance filters, directions and the local map directory |
| live.js and src/StockActivity.jsx | Change history, incremental refreshes and the one-minute simulation |
| inventory.js | File and MongoDB storage, atomic hold updates, availability and expiry rules |
| script.js, src/ and style.css | React screens, OCR, staff tools, location sorting and themes |
| push.js | Optional server-side Firebase push authentication and delivery |
| build.mjs and release.mjs | Compile the UI, copy local fonts and OCR assets, bundle the offline demo |
| test/ | API, live updates, MongoDB and mocked push tests |

## Connect verified inventory

Use a separate development database before using live stock. Back up existing records first. The app writes reservation and version fields to the same documents it reads.

1. Copy `.env.example` to `.env`. Set `MONGODB_URI` with a new restricted credential and an explicit database name. The collection is `medicines`. With an empty URI the app uses local demo mode. An invalid configured URI causes startup to fail.
2. Set `ADMIN_KEY`. Generate a separate random key for each staff branch and add each to `PHARMACY_KEYS` with the exact pharmacy name and locality. Each key must be at least 24 characters. Generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
3. Run `npm start` and enter your key in **Staff portal**. An empty database starts empty. Use **Add listing** for verified records. The demo buttons do not grant staff access in MongoDB mode.
4. For accurate distance sorting supply decimal latitude and longitude when creating a listing. Maps uses these coordinates when supplied and searches by pharmacy and area otherwise. Location permission is optional. Distances are straight-line estimates.
5. Keep each product, strength, form, pack size and batch distinct. Include strength, form and pack size in the dosage field. The app compares matching name and dosage labels. Check legacy records for missing or invalid fields before using reservations. An absent legacy expiry cannot be checked automatically.

### Data and update rules

The original endpoint `GET /search?medicineName=paracetamol` still works. It returns matching public entries without pickup details. Search in the browser filters the current inventory snapshot. Existing MongoDB records use the original `medicineName`, `dosage`, `purpose`, `pharmacyName`, `pharmacyLocation`, `contactNumber`, `price`, `quantity` and `available` fields. New records also support `expiry` as YYYY-MM-DD, numeric coordinates, `updatedAt`, `version` and embedded `holds`.

- Quantity means free packs. A confirmed hold immediately subtracts the reserved amount. Staff must enter free stock excluding pending pickups. Collection does not deduct it again. A cancellation or timeout releases it once.
- Holds last 30 minutes by default. The cleanup timer checks every five seconds and also runs on startup. Closed pickup history is pruned seven days after the original deadline. Dates use Indian Standard Time. A past expiry blocks reservation and collection.
- A stock mutation checks version and quantity before writing, so competing reservations cannot both take the same last pack. The server emits a stock event after a successful write. Connected browsers ask for changed listings using the last server cursor. A stale cursor, an added listing or a server restart triggers a full snapshot. The browser also checks in every 15 seconds for recovery. Recent stock history is kept in memory and clears at restart.
- To integrate a billing system, use the authenticated API and current version. Use a branch key as a Bearer token. Read the listing ID and version from `GET /api/state`, then send a JSON object containing quantity, price, expiry and version to `PATCH /api/items/{id}`. On HTTP 409 refresh stock and reconcile before retrying. Direct database edits bypass socket and push events. No pharmacy feed or billing account is connected by default.

### Record a pharmacy sale or delivery

The alternative to setting an absolute count is to record a movement. From a trusted billing server, send a JSON POST to `/api/items/{id}/movements` with a pharmacy-scoped Bearer key. Use a different opaque event ID for each transaction line. Retry timeouts with the same ID and body. Do not send customer names, patient IDs or prescription details.

```json
{"eventId":"shop14-receipt032-line2","kind":"sale","units":1}
```

- Use `sale` to deduct unreserved packs or `delivery` for received packs of the same batch. A new batch needs its own listing. An order already reserved in MediFind is completed through **Pickup queue**, without a second sale.
- The app stores the last 128 event receipts per listing. An identical retry in that window returns the original result with `duplicate: true` and makes no stock change. Conflicting IDs and insufficient stock return HTTP 409. Reconcile older events against the billing system instead of replaying them.
- Movement updates and reservations use the same concurrency checks. The public change log shows quantities and listing details only. Keep access keys on the billing server.

### Scanning and notifications

OCR runs locally with bundled Tesseract.js for printed English. Use a clear JPG, PNG or WebP under 8 MB and 20 megapixels. Matches are catalogue search suggestions. Verify the name manually against the prescription. No image is sent to the app server. The scanner does not validate prescriptions or recommend substitutions.

In-app alerts work while the tracker is open. Background push requires a Firebase project with Cloud Messaging enabled. Configure all three Firebase values in `.env` and run the source. Put the service account JSON outside the project. Set `FIREBASE_SERVICE_ACCOUNT_FILE` to its absolute path, `FIREBASE_WEB_CONFIG` to the single-line browser config JSON, and `FIREBASE_VAPID_KEY` to the public web push key. Use HTTPS or localhost, then choose **Alerts → Enable push alerts**. The app associates a device token with watched listing IDs. The push message is generic. Delivery to a live Firebase project has not been tested.

## Verify

`npm test` runs the local tests and skips the MongoDB cases unless `TEST_MONGO_PORT` points to an isolated local MongoDB server. To include them on Windows PowerShell, start a dedicated local test server and run the following with the correct port.

```powershell
$env:TEST_MONGO_PORT = "27017"
npm test
```

MongoDB tests create and remove their own randomly named databases on loopback. Mocked push testing needs no Firebase account.

## Deployment scope

The ZIP is a working single-server demo and a starting point for a pharmacy pilot. It does not publish the app or change the GitHub repository. It uses browser identities for customers and shared keys for staff. Before public use, add individual authenticated accounts, audit logs, abuse protection, verified inventory and pharmacy review procedures. Configure HTTPS, set `PUBLIC_ORIGIN` to the external origin without a trailing slash and set `SECURE_COOKIES=true`. Use a reverse proxy that forwards WebSocket upgrades. For a large network, add server-side query pagination and distribute change events across instances.
🚀 [Live Website – MediFind](https://medifind-hyderabad-bibek.dependablekumquat128.chatgpt.site) 
This is the link for the website....
