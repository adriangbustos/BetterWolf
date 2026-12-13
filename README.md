<h2 align="center">BetterWolf</h2>

<p align="center"><b>A new tab that feels like a quiet place, not another to-do list.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/LibreWolf-161-00acff" alt="LibreWolf 161">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
</p>

<p align="center">
  <img src="assets/Screenshot-294.png" alt="BetterWolf screenshot">
</p>

---

## What this is

BetterWolf is **BetterTab running in LibreWolf**. BetterTab was designed and written by **Rahul** — the original project is **[rahul-codes-insta/better-tab](https://github.com/rahul-codes-insta/better-tab)**. The wallpapers, the widgets, the clock and the whole look of the page are his work. This port started from the copy at **[KartikLakhotiya/better-tab](https://github.com/KartikLakhotiya/better-tab)**, which is a fork of it; all credit for the original belongs to its author.

Everything here is under the same MIT license as the original. If the page makes your day calmer, the stars belong to the original project: **<https://github.com/rahul-codes-insta/better-tab>**.

Not affiliated with or endorsed by the original author. No warranty, use at your own risk. If the original author would rather this fork did not exist, it goes away.

## What changed from BetterTab

- `browser_specific_settings.gecko` added (`id: bettertab@local`, `strict_min_version: 128.0`) so the add-on has a stable identity.
- The `favicon` permission is gone: site icons are fetched from the sites themselves instead of the browser-internal endpoint that only the original browser has.
- The "open your extensions page" message points at `about:addons`.
- The package is built with `build-xpi.ps1`, which writes forward-slash paths inside the archive. Windows zip tools write backslashes, and the result is an add-on that installs and then renders a blank page.

The port also keeps the search layout fixed while it opens and checks Gmail account slots independently. Pinterest has been removed from the add-widget choices. Existing public-link Pinterest widgets remain usable. Backup import keeps unrecognized fields instead of discarding them.

## Install

1. Download **[BetterWolf.xpi](https://github.com/adriangbustos/BetterWolf/raw/main/BetterWolf.xpi)** (or the whole repository, Code → Download ZIP).
2. Allow unsigned add-ons once: `about:config` → **Accept the Risk and Continue** → `xpinstall.signatures.required` → **false**.
3. `about:addons` → gear icon (top right) → **Install Add-on From File…** → pick `BetterWolf.xpi`.
4. Give it site access, or app icons and weather stay empty: Extensions button (puzzle icon) → BetterWolf → **Always allow on every website** (or just the sites you use).
5. Open a new tab.

## Update an installed copy

1. In BetterWolf Settings → About → **Local update**, download the latest `BetterWolf.xpi`.
2. Open `about:addons`, choose the gear menu → **Install Add-on From File…**, and select the downloaded XPI.
3. Install it over the existing BetterWolf add-on. **Do not remove BetterWolf first.** The XPI keeps the same add-on ID (`bettertab@local`), so Firefox updates the existing installation and retains its settings, notes, and wallpapers.

The add-on cannot install its own XPI in LibreWolf. This short manual step uses LibreWolf’s add-on manager.

## Build the package yourself

After changing any file, rebuild and reinstall:

```
powershell -ExecutionPolicy Bypass -File build-xpi.ps1
```

It writes `BetterWolf.xpi` next to the script, with forward-slash paths inside the archive. Windows zip tools write backslashes instead, and such a package installs and then shows a blank page.

## Make the first tab of a session show it too

LibreWolf builds the startup window before add-ons register their new tab page, so the very first tab can still be LibreWolf's own. Point the homepage at the page instead:

1. Type `about:debugging#/runtime/this-firefox` in the address bar.
2. In the BetterWolf card, copy the beginning of the **Manifest URL**: `moz-extension://<uuid>/`
3. Type `about:config` → search `browser.startup.homepage` → pencil → set it to `moz-extension://<uuid>/newtab.html`
4. Search `browser.startup.page` → if it is not there, click **+** → Number → name `browser.startup.page`, value `1`
5. Restart LibreWolf.

The UUID belongs to one browser profile. If you remove and reinstall the add-on, repeat steps 1–2.

## What does not work here

- **Private windows**, unless you allow the add-on on its card in `about:addons`.

## Trying it without installing

`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick `manifest.json` in this folder. It works unsigned and disappears when LibreWolf closes.

## Credits

- **BetterTab**, the original: [rahul-codes-insta/better-tab](https://github.com/rahul-codes-insta/better-tab), MIT. The copy this port started from: [KartikLakhotiya/better-tab](https://github.com/KartikLakhotiya/better-tab).
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT) runs the depth model in the browser.
- [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) (Apache-2.0) powers the 3D Wallpaper Engine.
- [Open-Meteo](https://open-meteo.com/) for free weather data.
- Oswald and Inter fonts, SIL Open Font License.

## License

MIT, see [LICENSE](LICENSE).
