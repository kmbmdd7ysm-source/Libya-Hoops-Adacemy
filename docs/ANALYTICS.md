# Storefront activity

With analytics consent, the Academy sends an approved event name through its own activity gateway. Center Vision increments the daily count for the corresponding LHA storefront indicator. The request omits cookies and the referring URL. The event body contains only the name.

The browser starts sending after opt-in and stops when consent is withdrawn, including changes received from another tab. The activity call is best effort. Network failures can leave the central count lower than the number of interactions.

See [event definitions](ANALYTICS_EVENTS.md) for the supported categories.
