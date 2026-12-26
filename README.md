# Card Battle!

Snap your own Pokémon cards and battle a friend, each on your own phone or tablet.
Nothing to install, no account, no cost. It runs on GitHub Pages.

## Put it on GitHub

1. [Create a repository](https://github.com/new) and make it **Public**.
2. Click **uploading an existing file**, drag in **all the files** from this folder (unzip first), then click **Commit changes**.
3. Go to **Settings → Pages**, set the branch to **main** and the folder to **/(root)**, then click **Save**.
4. After a minute or two, open `https://your-id.github.io/repository-name/`.

Opening `index.html` by double-clicking it does not work. Use the address above.

## Rules

- Each player brings 1 to 10 cards. The two players can have different numbers of cards.
- Both players secretly pick a card. The cards are revealed at the same time.
- When both players tap **Attack!**, both cards hit at once and lose HP equal to the other card's attack.
- At 0 HP a card is out and its player picks a new one. The surviving card keeps its remaining HP.
- The first player to run out of cards loses. If both run out together, it's a draw.
- If a card has several attacks, the strongest one is used. You can change it when you add the card.

## Files to edit

| File | What it holds |
| --- | --- |
| `lines.js` | Battle lines such as "Go! Charizard!" |
| `game.js` | Battle rules |
| `scene.js` | Attack scene and type effects |
| `sound.js` | Sound effects and music |
| `art.js` | Where Pokémon pictures and cries come from |
| `config.js` | Maximum number of cards, connection server |
| `style.css` | Colors and layout |
| `ocr.js` | Where and how the card text is read |

## Good to know

- Photos are read on your own device and sent only to your opponent's device. They are never uploaded to GitHub.
- PeerJS's free public server introduces the two devices. If connecting fails, try the same Wi-Fi.
- Pokémon pictures and cries are loaded by link from the public [PokeAPI collection](https://github.com/PokeAPI/sprites) and kept on the player's device. They are copyright The Pokémon Company and are not included in this repository. Without them, the card photos fight instead.
- If the player who created the room reloads the page, the battle ends. The other player can rejoin with the same code.

## Built with

PeerJS (MIT), Tesseract.js with Korean and English data (Apache-2.0), the pokemon name list (MIT), type data from @pkmn/dex (MIT), and the Jua font (OFL).
This is an unofficial fan project for personal use, not affiliated with The Pokémon Company.
