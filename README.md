# Cut Wizard

A cut list optimizer for lumber and sheet goods (drywall, plywood). Enter the stock you can buy and the pieces you need, and Cut Wizard lays out the cuts to use the least material, or the least money when you enter prices.

**Use it online:** https://robwinship.github.io/Cut_Wizard/

It runs entirely in your browser. There is nothing to install and no account, and your projects stay on your device.

## Features

- **Lumber (1D):** works out how to cut boards, mixing stock lengths (8', 10', 12', …) to find the cheapest combination.
- **Sheets (2D):** lays out drywall or plywood using only edge-to-edge (guillotine) cuts that you can make with a saw or by scoring drywall. Pieces can be rotated, or locked to keep the grain direction.
- **Trim / baseboard:** enter wall lengths, door openings and window openings, plus the trim lengths you can buy. Cut Wizard tells you how many boards to order.
  - Walls longer than your longest stock are split at splice joints.
  - Doors get casing on 2 legs and a head; windows get casing on all 4 sides, sized by the casing width.
  - An "extra per piece" setting adds length to each piece to allow for miters and coping.
- Accounts for blade kerf and edge trim.
- Accepts sizes like `7' 3-1/2"`, `87 1/2`, `8ft` or `96`. Millimetres are supported too.
- Shows a shopping list, cost, waste %, scale drawings, step-by-step cut marks and the offcuts worth keeping.
- Can be printed. Projects save automatically.
- Lays out for a desktop screen and adapts to a phone screen.

## Running it

### Windows

- **Online:** open the link above in Edge or Chrome. To install it as an app with its own Start-menu entry and window, click the **App available / Install** icon in the address bar.
- **Offline:** download or clone this repo and double-click **`Start Cut Wizard.bat`**, or open `index.html`.

### Phone

Open the link above.

- **iPhone (Safari):** tap **Share → Add to Home Screen**.
- **Android (Chrome):** tap **⋮ → Install app**.

Once installed, it also works offline.

## Settings

| Setting | Meaning |
|---|---|
| Blade kerf | Material each saw cut removes (1/8" is typical). Use 0 for scored drywall. |
| Edge trim | Amount trimmed off each end or edge to clean up factory edges. |
| Keep offcuts at least | Leftovers this size or larger are listed as reusable. On sheets, both sides must meet it. Smaller leftovers count as scrap. This only affects labels, not the layout. |

## How it works

- **Boards:** first-fit and best-fit decreasing, tried with each stock length and with mixes of lengths. Afterwards, each board is swapped down to the cheapest stock that still fits its cuts.
- **Sheets:** guillotine bin packing (best-area fit), tried with several sort orders and split rules.
- The best result is the one with the fewest unplaced pieces, then the lowest cost (or the least stock), then the largest leftover.

These are heuristics: the layouts are very good, but not guaranteed to be the best possible.

## Development

The project is plain HTML and JavaScript with no build step.

| File | Purpose |
|---|---|
| `optimizer.js` | Algorithms (pure functions) |
| `app.js` | User interface |
| `index.html` | Page and styles |
| `sw.js`, `manifest.webmanifest` | Offline support and installing as an app |

To run the tests, use `node tests.js`, or open `test.html` in a browser.
