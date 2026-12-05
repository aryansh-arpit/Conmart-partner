# Conmart SMS / OTP service configuration review

**Date:** 2026-09-21 (UTC+05:30)  
**Tenant:** Conmart  
**Overall result:** **FAIL** for customer-login SMS OTP. Configuration is not usable for SMS OTP; no SMS provider is selected/configured and the login-via-verification-code feature is disabled.

## Findings

### 1. Authentication / customer login
- **URL:** `https://conmart.hyperzod.app/settings/authentication#LoginViaOtp`
- **Authentication → Login Via Verification Code:** **Disabled** (toggle off). The admin search result is named **Login via OTP**, while the page label is **Login Via Verification Code**.
- User registration is enabled, but that does not enable phone OTP.

### 2. Notification channel / SMS provider
- **URL:** `https://conmart.hyperzod.app/settings/notification`
- **Channel Settings → SMS:** provider list is present, but **no provider radio button is selected**.
- Providers shown: Twilio, yCloud, SMSTo, MSG91, Vonage, WebSms (NZ), Omantel, and Peleka. No Textlocal or Fast2SMS entry was shown.
- The SMS logs dialog is empty (no rows for Channel/Service/Response Body/Status/Created At).
- No safe Test button was offered; no SMS was sent. Storefront login flow was not opened because admin configuration was conclusive and no test number was available.

### 3. Provider configuration forms (opened read-only)
- **MSG91 Configure:** blank `Auth Key`, `Sender`, `Short Url`, `Order Status Template Id`, and `Login Otp Template Id` fields. No sender ID/DLT value is present.
- **Twilio Configure:** blank `Sid`, `Auth Token`, `Phone Number`, and `Sender Id` fields.
- Secrets were not copied or reported.

### 4. Notification templates and channel toggles
- **URL:** `https://conmart.hyperzod.app/settings/notification#CustomerNotifications`
- Template Settings → Customer Notifications → **Login OTP**:
  - SMS channel toggle is **off**.
  - Email channel toggle is **on**.
  - SMS template currently displayed: `Dear {{{USER_NAME}}}, your OTP is {{{OTP}}}.` (placeholders retained; no change made).
- The Login OTP email template dialog showed warning: **“Email Service Provider Not Configured”** and directs to Channel Settings.
- Reviewed customer/admin/merchant notification rows show SMS toggles off; no SMS channel is enabled for the reviewed events.

### 5. Other likely configuration locations
- **Settings overview:** `https://conmart.hyperzod.app/settings` — Authentication and Webhooks & API Keys are available; no separate SMS page was listed.
- **Webhooks & API Keys:** `https://conmart.hyperzod.app/settings/webhooks` — existing webhooks are printer/delivery related; API Keys section states there are no records. No SMS credential or provider entry.
- **Apps:** `https://conmart.hyperzod.app/apps` — searching `SMS`, `Twilio`, `MSG91`, and `OTP` returned no app result. Admin navigation search surfaced only Authentication → Login via OTP and notification pages.

## Can SMS OTP work for customer login?
**No.** It cannot work in the current state: Login Via Verification Code is disabled, the Customer Notifications → Login OTP SMS channel is disabled, and no SMS provider is selected or configured. MSG91/Twilio credentials and sender/template fields are blank. Support/tenant setup is required before enabling the feature; do not enable it or add credentials without an approved provider configuration.

## Screenshots
- `/workspace/qa/screenshots/2026-09-21_sms_authentication.png`
- `/workspace/qa/screenshots/2026-09-21_sms_login-otp-disabled.png`
- `/workspace/qa/screenshots/2026-09-21_sms_provider-list.png`
- `/workspace/qa/screenshots/2026-09-21_sms_msg91-config-empty.png`
- `/workspace/qa/screenshots/2026-09-21_sms_twilio-config-empty.png`
- `/workspace/qa/screenshots/2026-09-21_sms_customer-notifications.png`
- `/workspace/qa/screenshots/2026-09-21_sms_login-otp-template.png`
- `/workspace/qa/screenshots/2026-09-21_sms_login-otp-email-warning.png`
- `/workspace/qa/screenshots/2026-09-21_sms_logs-empty.png`
