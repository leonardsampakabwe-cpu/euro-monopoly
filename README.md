# Euro Monopoly

A multiplayer property game for the browser, with a stock market, Bank loans and loans between players. The rules are in [RULES.md](RULES.md).

## Start

You need [Node.js](https://nodejs.org) 22.12 or newer, up to 26.

```
npm install
npm run build
npm start
```

After the first time, `npm start` is enough. Run `npm run build` again when the code changes.

Open http://localhost:3001. Players on the same Wi-Fi can open `http://<your computer's IP address>:3001`. Set `PORT` to use another port.

- **Play online:** create a room and share its code or link.
- **Play on this computer:** everyone takes turns on one screen. The game is saved in the browser.
- **Tutorial:** a tour of about 11 minutes that you play along with. It explains the rules and how to start a game with friends.

The dice roll and the pieces move across the board. The **Animations** button at the top of the game turns this off and on. A browser that cannot draw 3D (WebGL) shows the pieces as letters and the buildings as small icons.

A player who loses connection keeps their seat, and the host can remove them if they do not come back.

Running online games are saved in the `saves/` folder after every move, so they go on after a server restart. Set `SAVES_FOLDER` to keep them somewhere else. Keep the folder private: it holds what players need to take their seats. Rooms that have not started are not saved. A game that nobody is connected to for 12 hours is deleted, and a game cannot continue after you change the tiles or cards.

## Put it online

The page and the game server are one service, so any host that runs Node or Docker and allows WebSockets will do.

- **Render:** with the code on GitHub, open the [Render dashboard](https://dashboard.render.com), choose **New > Blueprint** and connect the repository. `render.yaml` holds the settings. If the site does not update by itself after a change on GitHub, open the service there and choose **Manual Deploy > Deploy latest commit**. The free plan goes to sleep after 15 minutes without players and needs about a minute to wake up. **Running games are lost** each time it sleeps, restarts or updates. To keep them, use a paid plan with a disk and set `SAVES_FOLDER` to a folder on that disk.
- **Docker:** running games are kept in the `euro-monopoly-saves` volume.

  ```
  docker build -t euro-monopoly .
  docker run -p 3001:3001 -v euro-monopoly-saves:/saves euro-monopoly
  ```

`/health` shows whether the server is up and how many rooms are open.

## Work on the code

```
npm run dev     # page on http://localhost:5173, server on 3001, both reload on changes
npm test
npm run build
```

| Folder | What is in it |
|---|---|
| `data/` | Board, cards and money |
| `src/engine/` | All game rules. No React, no network |
| `src/ui/` | The game screens |
| `src/ui/pieces3d/` | Everything in 3D: the pieces (`models.ts`), the houses, hotels and flags (`buildings.ts`, `town.ts`), and the view that draws them (`stage.ts`) |
| `src/tutorial/` | The tutorial. The chapters are in `script.tsx`. Change them when a rule changes |
| `src/online/` | The browser side of online play, and the messages it shares with the server |
| `server/` | Rooms and the game server |

## Use your own board

Edit the files in `data/`. Prices are whole euros.

- `board.json`: 40 tiles in order, starting at GO. A street's `rents` are: empty, 1 to 4 houses, hotel. Its `street` is a well-known street in that city for the property card, and can be left out.
- `cards.json`: Chance and Community Chest. `moveTo` cards use a tile's `id`.
- `bank.json`: how many of each note, plus houses, hotels, starting cash and GO.

If something is wrong, the error names the file and the entry. Many tests use the placeholder cities and amounts, so they need updating when you swap the board.
