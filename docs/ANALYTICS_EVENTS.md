# Storefront event definitions

The Academy allowlist in `src/services/storefrontEvents.js` corresponds to the event names accepted by Center Vision. An event contributes to the Academy’s UTC daily count.

| Events                                | Counting rule                                                                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page_view`                           | Each distinct path or query visited while consent is active. A fragment-only change keeps the same view. The URL stays in the browser.                                                                               |
| `view_item`, `begin_checkout`         | Once per product view or nonempty checkout visit while consent is active, including when a cart finishes loading on the checkout page.                                                                               |
| `add_to_cart`                         | A committed addition that puts a new line in the cart or increases its quantity. A repeated event registration and a product already at its stock limit produce no addition.                                         |
| `comparison_add`, `comparison_remove` | A user action that changes the comparison list. Clearing a nonempty list counts as one removal action. Restoring a list from storage or Center Vision produces no activity.                                          |
| Other approved actions                | Header and checkout navigation, country and currency choices, search, language selection, newsletter signup, social links and sharing. Repeated calls for the same event name within 350 milliseconds are coalesced. |
