# snow-pile-effect

Snow for your website that visitors can play with. It falls, piles up on the HTML elements you choose, and can be rolled into snowballs. Drag one through a pile and it grows, let go to throw it, drop it from high up and it breaks apart.

**[Try the live demo](https://i-harshit-sharma.github.io/snow-pile-effect/)** · [npm](https://www.npmjs.com/package/snow-pile-effect) · [GitHub](https://github.com/i-harshit-sharma/snow-pile-effect)

- **Real piles.** Snow settles into rounded, uneven drifts that follow rounded corners and stay attached when elements move, scroll or resize.
- **Real snowballs.** They roll, slow down, go around the elements that catch snow, and turn back into snow where they break.
- **Works with any framework, or none.** Plain TypeScript with no runtime dependencies.
- **Stays out of the way.** The page underneath remains clickable, and visitors who ask for reduced motion don't get any.

## Quick start

```sh
npm install snow-pile-effect
```

```ts
import { createSnow } from "snow-pile-effect";

createSnow({
  surfaces: ["header", "signup-card"], // ids of the elements that catch snow
  interaction: "ball",
});
```

It now snows over the whole page. Flakes fall past everything except those two elements. Once snow has piled up, click it or drag it.

## Choose where it snows

A surface can be an element, an element id (`"card"` or `"#card"`) or a CSS selector. A string is tried as an id first.

```ts
// Inside one element only, piling up on its cards and along its bottom edge
createSnow({ container: "hero", surfaces: ".card", floor: true });
```

## Choose what visitors can do

| `interaction` | Click a pile | Press and drag |
| --- | --- | --- |
| `"none"` (default) | Nothing | Nothing |
| `"clear"` | The snow there disappears | Wipes snow away |
| `"ball"` | A snowball rolls off | Holds a snowball, which grows as it picks up snow; let go to throw it |

It works with mouse and touch. The snow takes the pointer only right over a pile or a ball.

A snowball breaks when it falls further than `breakHeight`, or is thrown as hard:

```ts
createSnow({ surfaces: "card", interaction: "ball", breakHeight: 400 });
```

## Change it while it snows

`createSnow` returns an object that controls the snow:

```ts
const snow = createSnow({ surfaces: "card" });

snow.update({ wind: -120, speed: 250 }); // the piles stay
snow.destroy();
```

| Method | What it does |
| --- | --- |
| `update(settings)` | Changes any option except `container`, `surfaces`, `zIndex` and `respectReducedMotion` |
| `addSurface(target)` | Lets more elements catch snow |
| `removeSurface(target)` | Stops elements catching snow, and removes the snow on them |
| `clear()` | Removes all piles and snowballs |
| `pause()`, `resume()` | Freezes and continues. `resume()` also starts snow that reduced motion held back |
| `destroy()` | Stops, and removes everything it added to the page |

## Options

**Where**

| Option | Default | |
| --- | --- | --- |
| `container` | whole viewport | Element, id or selector to snow inside |
| `surfaces` | none | One target, or a list of them, that catch snow |
| `floor` | `false` | Also pile snow along the bottom |
| `passThrough` | `0` | Share of the flakes, 0 to 1, that fall past surfaces as if they weren't there |
| `zIndex` | `9999` | z-index of the canvas |

**Flakes**

| Option | Default | |
| --- | --- | --- |
| `count` | by area, up to 400 | Number of flakes in the air |
| `size` | `[1, 3.5]` | Smallest and largest radius, in px |
| `aspect` | `1` | Width compared to height; `2` is twice as wide as tall |
| `color` | `"#fff"` | Any CSS colour, also used for piles and snowballs |
| `speed` | `90` | Fall speed of the largest flakes, in px per second; small ones are slower |
| `wind` | `0` | Sideways drift, in px per second; negative blows left |
| `sway` | `18` | Side-to-side sway, in px per second |

**Piles and snowballs**

| Option | Default | |
| --- | --- | --- |
| `accumulation` | `3` | How fast snow builds up; `6` is twice as fast |
| `maxDepth` | `24` | Deepest a pile gets, in px; narrow elements hold less |
| `melt` | `0.1` | Depth that melts per second, in px; `0` turns melting off |
| `interaction` | `"none"` | `"none"`, `"clear"` or `"ball"`, see above |
| `breakHeight` | `200` | Fall that breaks a snowball, in px; `Infinity` makes them unbreakable |

**Accessibility**

| Option | Default | |
| --- | --- | --- |
| `respectReducedMotion` | `true` | Don't start for visitors who ask for reduced motion |

## React

Create the snow in an effect, when the elements exist. In Next.js, the component also needs `"use client"`.

```tsx
import { useEffect, useRef } from "react";
import { createSnow } from "snow-pile-effect";

export function SnowyCard() {
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const snow = createSnow({ surfaces: card.current!, interaction: "ball" });
    return () => snow.destroy();
  }, []);

  return <div ref={card}>Snow lands on me</div>;
}
```

## If something looks wrong

- **There is no snow.** Your system may ask for reduced motion. On Windows, check Settings > Accessibility > Visual effects > Animation effects.
- **You can't see the snow.** It is white by default, so on a white page set `color`.
- **An element gets no snow.** Something above it that catches snow may be sheltering it.
- **A pile shows although its element is scrolled out of view.** This happens when the element is inside its own scrolling box. Use that box as the `container`.
- **Snow doesn't line up with a rotated element.** Rotated elements are treated as upright boxes.
- **`require()` fails.** The package contains ES modules only.
- **A `container` changed position.** One with `position: static` becomes `relative` until `destroy()`.

## Development

```sh
npm install
npm test      # build and run the tests
npm run demo  # playground at http://localhost:5173
```

The playground is [demo/index.html](https://github.com/i-harshit-sharma/snow-pile-effect/blob/main/demo/index.html). It is published to GitHub Pages on every push to `main`, once Settings > Pages > Source is set to **GitHub Actions**.

## License

[MIT](LICENSE)
