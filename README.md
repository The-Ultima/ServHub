# ServHub

## Run locally

Use Node.js 22 LTS. Node.js 26 may require Python and C++ build tools to compile the SQLite dependency. From this folder, run:

```powershell
npm install
npm start
```

Open `http://localhost:3000` for the homepage, `http://localhost:3000/services` to search local providers and request a service, or `http://localhost:3000/login` for customer/provider login and signup. The services directory reads provider profiles from SQLite and refreshes while open, so newly registered providers appear without a manual page reload.

Accounts use an Indian mobile number and password; enter the 10-digit mobile number after the fixed `+91` prefix. Signup and changes to phone or email do not require verification codes. Provider signup also collects their service address, service category, and years of experience. Providers can explicitly opt in to WhatsApp booking alerts during signup or later from their account page. Bookings require a signed-in customer account and are stored as pending requests with the selected provider, date, time, and location.

After signing in, open **Account settings** to update your name, address, phone, email, and profile picture. Providers can also update their service category and experience or temporarily withdraw and restore their public listing.

Password recovery is not available from the sign-in page. The homepage also links to Painter and Chef categories; providers can select either category during signup or from account settings.

### WhatsApp setup

Provider booking alerts use the Meta WhatsApp Business Cloud API. Copy `.env.example` to `.env`, then set the access token and phone number ID for your WhatsApp Business phone number. Create and get approval for:

- A utility template named `servhub_booking_alert`, with this positional body: `New booking #{{1}} for {{2}}. Customer: {{3}} ({{4}}). Date: {{5}}, time: {{6}}. Service address: {{7}}.`

The template names and language codes can be changed in `.env`. Messages are only sent after Meta accepts the request; bookings remain saved if an alert fails. Providers who have not opted in will not receive booking alerts. WhatsApp Business setup, template approval, recipient opt-in, and any applicable messaging charges are managed through Meta.

Provider profile withdrawal hides the listing without deleting the account or booking history. Profile pictures accept JPG, PNG, or WebP up to 2 MB.

SQLite creates `data/servhub.sqlite` the first time the server starts; passwords are stored as hashes.
