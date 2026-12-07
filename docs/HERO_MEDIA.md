# Academy homepage media

The homepage uses the existing Academy media in `public/media/hero/`:

- `lha-hero-poster.webp` for the wide hero and `lha-hero-poster-mobile.webp` on mobile.
- `lha-hero.mp4` for the optional muted hero film. The current file is 7.5 seconds, H.264, 970×512, and has no audio track.

The photos load without the film. The film is requested only when the visitor chooses **Watch the film**. It plays inline, can be paused, does not loop, and returns to the poster if it cannot play. Visitors who prefer reduced motion see the same static default and can deliberately choose to play. Training and shop actions do not depend on the film.

To swap in final approved assets later, replace the files and verify both poster crops and playback on narrow Arabic/English layouts. Use a fast-start MP4 for the web and an appropriately compressed mobile poster. Only use media and distribution rights confirmed by the owner.
