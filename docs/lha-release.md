# Academy release and recovery

Use Node 22 and npm 10. Keep production credentials out of previews. The academic and financial authority is Center Vision. Browser routes consume the academy API. Verify the target of CENTER_VISION_API_BASE_URL from the deployment metadata before promoting. The default destination can be live. Never exercise it with test records.

## Current paths

- Identity, addresses and shopping state go through api/customer.js and the LHA customer module. Separate cookies, confirmed identity, storage keys and receipt scopes protect guest and account state. Profile picture writes carry no marketing intent.
- Use api/commerce-settings.js for money, payment eligibility and training periods. Use api/center-vision-inventory.js for product availability and central quotes. Local size/color options and localized content still require approved releases.
- Cash orders use api/order-notification.js. A lookup-only recovery must never create an order. Retain the original key, customer, contents and snapshot. Check the central order and receipt before any intervention. Training cash requires LY and a matching central policy. A recorded order, a payment, a shipment and a training activation are separate steps.
- The formspree filenames are compatibility names for Center Vision inquiries. The storefront route handles newsletter, permitted activity, event and hosted operations. The retired export endpoint returns 410.
- The supabase directory, catalog:generate, test:db, historical SQL and old QA summaries are historical tools or evidence. Do not use them to configure accounts, change live stock, create orders or certify a release. validate:cloud-readiness checks historical files only.

## Publication and payments

Run `node scripts/check-publication.mjs snapshot.json` on an approved offline JSON object with inventory (authority, variants with sku and available, optionally size, color and price) and offers (the public Center Vision array). A nonzero exit requires reviewing unmatched IDs, missing periods, invalid values and unbookable programs. No writes are made. Compare central IDs against the physical size/color sheet independently when those attributes are absent. Never infer quantity from a missing row. New external programs require unique approved IDs, two languages, licensed content and explicit duration/access terms before display. A temporary lack of seats may withhold an otherwise valid offer.

Keep hosted payment inactive until the bank contract is certified. Configure exact HTTPS origins in CENTER_VISION_CHECKOUT_ORIGINS for cards and CENTER_VISION_WALLET_ORIGINS for wallets only after approval. Redirects and browser success pages are insufficient. Require the central reconciled status.

## Promotion gates

1. Verify the old and new client against an isolated Center Vision release, including old sessions, stale snapshots, interrupted payments and denied storage. Keep service-origin metadata and build hashes with the release. Never use a public preview against real customer records.
2. Run qa:fast, coverage, coverage:critical, build, browser and Lighthouse checks. Compare existing reference images before and after. Confirm both previous immutable client generations are present. Deploy the compatible API first, then the administrative client and storefront.
3. For a conflict or a mismatch, keep evidence and suspend promotion. Roll the storefront alias back to the last approved artifact first. Keep the compatible service through reconciliation of pending orders and held seats. Never delete a retry key, reissue a payment or restore an old database merely to roll back application code.
