# Connect WhatsApp with Facebook (Embedded Signup)

Adds a **Connect with Facebook** button in *Businesses → Connect WhatsApp*. A client logs in with
Facebook, picks or creates their WhatsApp Business Account and number, and the platform saves the
number to that business. Manual entry (Phone Number ID, WABA ID, token) still works.

## One-time Meta setup
1. Your Meta app is a **Business** app with the **WhatsApp** product. To onboard other companies'
   numbers you need **Tech Provider** status (Business verification + App Review for
   `whatsapp_business_management` and `whatsapp_business_messaging`).
2. Add the **Facebook Login for Business** product. Under *Configurations*, create a config of type
   **WhatsApp Embedded Signup** and copy its **Configuration ID**.
3. In *Facebook Login for Business → Settings*: turn on **Login with JavaScript SDK** and add your app
   domain (e.g. `https://app.rarevo.in`) to **Allowed Domains for the JavaScript SDK** and to
   **Valid OAuth Redirect URIs**. The site must be served over HTTPS.
4. Set the webhook callback URL (shown in the app after you connect) and subscribe to `messages`.

## Backend `.env`
```
META_APP_ID=your_app_id
META_APP_SECRET=your_app_secret
META_ES_CONFIG_ID=your_configuration_id
# optional: register new numbers for Cloud API with this 2-step PIN
META_ES_REGISTER_PIN=123456
```
Restart the backend. The button shows up only when all three required values are set. Until then the
modal says which ones are missing.

## What happens on connect
1. `FB.login` with your config ID returns a one-time code. The popup also reports the chosen
   `waba_id` and `phone_number_id`.
2. `POST /api/businesses/:id/whatsapp/embedded` exchanges the code for a business token. If the IDs
   weren't reported, it finds the WABA through `debug_token`. Then it lists the WABA's numbers,
   subscribes the app to the WABA's webhooks (`subscribed_apps`), optionally registers each number,
   and saves the number(s) encrypted under that business. The first number becomes the default.
3. Business status moves from *Onboarding* to *Active*, and the action is written to the audit log.

A business can hold several numbers. Run the signup again, or add more numbers manually. A number
belongs to only one business. Inbound webhooks go to the right business by `phone_number_id`.
