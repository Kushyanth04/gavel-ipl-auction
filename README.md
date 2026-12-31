# Gavel: IPL auction with friends

A live, multiplayer IPL-style auction for your group. Everyone joins a room, claims a franchise, and bids in real time. When the squads are set, each owner builds a Playing XI with Impact Player subs, and an AI judge (your own ChatGPT or Claude) scores every team and declares the winner.

## What's in it

**Auction (like the original)**
- Create a room, share the 6-letter code or link, up to 10 franchise owners (plus spectators).
- IPL-style sets: 2 marquee sets, then rounds of batters, all-rounders, keepers, fast bowlers and spinners from strongest to weakest.
- Official-style increments: +₹5 L under ₹1 Cr, +₹10 L to ₹2 Cr, +₹20 L to ₹3 Cr, +₹25 L above.
- Real IPL rules, fixed for every room: ₹120 Cr purse, squads of 18 to 25, max 8 overseas in a squad and 4 in the XI. 18 is a target, not a block: short squads show in orange and lose bench-depth marks with the judge. You also can't overspend and be left unable to field 11.

**New features**
- **No-bid timer:** a player with no bids goes unsold after 5 s (configurable).
- **Bidding-war timer:** every bid resets the clock (6 s), and each extra team in the fight adds 2 s (up to +6 s). "Going once / going twice" in the last seconds.
- **Pass:** anyone can pass on a player. If everyone else has passed, the lot closes right away (sold to the leader, or unsold if nobody bid).
- **Host controls:** pause/resume, skip player, sell now, skip the rest of a set, end auction.
- **Wishlist + accelerated round:** star players you still want. The host can run an accelerated round where only starred players (from the remaining pool and the unsold list) come back.
- **"I'm done" button:** owners mark themselves satisfied (they auto-pass). When everyone is done the host is prompted to end the auction. The host can end it at any time.
- **Team builder:** pick your XI and drag the ⠿ handle to set the batting order, tap C, VC and WK for captain, vice-captain and wicketkeeper, and add up to 5 Impact Player subs (first one is preferred). Player ratings stay hidden here so picks and trades come from your own cricket knowledge. Overseas rules are checked (max 4 in the XI; if the XI already has 4, impact subs must be Indian). A checklist flags a missing keeper, too few bowlers, no spin or pace option, etc. Auto-pick is there if you're lazy.
- **Judging across venues:** every judge also rates how each XI travels across IPL pitch types (flat Chinnaswamy/Wankhede, turning Chepauk/Ekana, pace-and-bounce Mullanpur/Dharamsala, big grounds, dew) and shows a Pitches score plus a one-line venue note on the results.
- **Judging:** the host taps **Start judging**, which locks every XI. They copy the prompt into ChatGPT or Claude (web search on if they have it), wait for the full answer and paste it back exactly as it is. The prompt asks the AI to check each player's latest form, including SMAT, Vijay Hazare, Ranji and state T20 leagues for uncapped players, to treat anyone it can't find as an average squad player, and to score on a fixed scale without bunching teams together. A verdict code in the prompt stops an old or wrong answer being pasted, and everyone can read the raw answer after the reveal. The **built-in scorer** (player ratings only) is the instant backup. While the host is away in ChatGPT, nobody can take over as host.
- **Guessing game first:** 3 random questions from a bank of 21 (who wins, who finishes third, best bowling attack, most lopsided team...). Everyone's picks lock the moment the host copies the prompt, so nobody (host included) can peek at the AI's answer. Picks stay hidden until the reveal, which shows who picked what. The best guesser of each round wins the 🔮 Oracle badge and +1 room point for their team (ties all get it).
- **What the AI sees:** every team's XI, Impact subs and bench with roles and prices (it judges whether the bench is real injury cover). For the final verdict it also gets each team's round 1 score and verdict plus what changed since (released, mini auction buys, trades, XI changes), and is told to score the new squads fresh.
- **The reveal:** teams are revealed one at a time from last place to first, each with its score, verdict, best and worst buy and bench note. On the final verdict it ends with the **game champion**: most points this game across both verdicts, the mission and Oracle points. Skip any time.
- **Reactions and banter:** four fixed reaction buttons (🔥 😂 💸 🤡) and 💬 with one-tap banter lines in a bar at the bottom, next to Join voice. Reactions, banter and short chat messages (up to 40 characters, one every 5 seconds each) float up everyone's screen, see-through, with the sender's team and name. ☰ → Floating off hides them on your phone.
- **Joining late:** teams lock when the auction starts, but someone who joins mid-game can ask to take over any bot's team (its squad and purse). The host gets Allow / Keep bot. If several friends are coming late, the host can add bot seats mid-auction from ☰ (they start with a full purse) for them to take over. Otherwise late joiners watch and play the next game.
- **Bots in the trade window** look at what a deal does to their best XI: they won't weaken it for value on paper, guard their best two players and their only keeper, and say yes to deals that genuinely improve them. They also act on their own once the window opens: a team in the bottom half or with a weak XI releases overpaid spares, and a bot with a hole (keeper, spinner, batting or bowling) may offer cash for a human team's bench player. In the mini auction they spend what's left of their purse instead of sitting on it.
- **Auto XI** (bots, and anyone whose XI timer runs out): a keeper, at least six real batters, five or six bowling options with all-rounders first, the overseas cap, a sensible batting order, and an Impact Player that covers whatever the XI is shortest of.
- **During bidding:** one outbid card at a time, and when you scroll away from the bid panel a slim bar at the bottom keeps the player, price, seconds left and a BID button in view. Tap it to jump back.
- **Stars are private:** when one of your starred players comes up, the card shows "★ Your star is up" with one light vibration, only on your phone. No sound and no warning beforehand, so nobody can sit out until their stars arrive. The ★ counts only show in the accelerated round and the trade window.
- **Squads tab** shows each submitted team as Playing XI, Impact subs and Bench.
- **Skip this set:** any owner can ask to skip the rest of a set; when every human owner has asked, it goes to unsold (the host can still skip on their own).
- Chat, sold log, all squads, sounds, outbid vibration on phones, reconnect-safe (refreshing keeps your seat), and rooms survive a server restart (they come back paused, the host taps Resume).
- **Player IDs:** pick an ID and a 4-digit PIN on the home screen and your titles, average finish and past games follow you to any phone. Guests can claim an ID later and keep the games they already played. No email, no passwords to remember.
- **Home screen:** your player ID on top (or play as a guest), then Create a room and Join a room side by side; you pick your franchise inside the room. If one of your groups has a room going, or the room you left is still running, a banner offers to join it. Below that, a Groups card (start or join the group's room, members, add a friend, join code) and a Stats card: You, Groups (season table, all-time table and past seasons; tap anyone) and Find a player by ID.
- **In a room:** 📊 shows your stats, everyone in the room and your groups' leaderboards. The top bar has sound on/off, 📊 and ☰. ☰ has the player list, invite link and Exit room (your seat and team stay yours; if you're on voice you stay on it, with a small voice bar and a Back to room button on the home screen). The host also gets **Restart game** (back to the lobby with the same teams, full purses and empty squads; that attempt doesn't count) and **End room** (closes it for everyone). A host can also end a room they left from the home screen banner.
- **Profile and groups:** your profile shows games by day with Round 1 and final points, the mission you had and whether you completed it, and guessing-game points. In a room, tap 📊 next to anyone in the 👥 list to see their stats. Make a group for your crew (join code, or add friends by player ID), start a room for the group with one tap so everyone sees it on their home screen, and get a leaderboard of titles, points, average finish, missions and guessing points across every game each member plays.

**After the mega auction**
- **Trade window vote:** once the mega results are in, every owner votes. If yes beats no, the trade window opens (ties mean no). The host can close the vote early.
- **Trade window:** release players (their full price goes back into your purse; undo allowed until the mini auction starts), and send trade offers to other teams: any mix of players both ways plus cash. Salaries move with the players. The receiver accepts or rejects; offers that would break squad size, overseas limits or a purse are blocked.
- **Mini auction:** host starts it with either the full leftover pool (released players first, then unsold and never-auctioned) or only released + starred players. Purses carry over. Mini-auction overseas rule is shown: a player only takes home ₹18 Cr and the rest goes to the BCCI, but your purse pays the full bid.
- **Re-judged:** owners update their XI and Impact subs, the judge runs again, and the results page shows how each team's score moved from the mega round. That result is final.
- **Then:** host either starts a new mega auction in the same room (same link, everyone stays, past winners are listed in the lobby) or ends the game. Anyone can start a new room.

**Sets view**
- A Sets tab shows every set still to come and the players in each (the current set is marked Now, the following one Next). In the lobby it previews the whole order. Tap any player to star him for an accelerated round.

**Phone + voice**
- Works in any phone browser. "Add to Home Screen" installs it like an app, and the screen stays awake during the auction.
- **Voice chat** built into every screen: tap Join voice; the mic button shows a green dot when you're live and a red dot when muted, Leave sits right next to it, and the "N on call" chip lists who's talking, muted or connecting. If a phone or WhatsApp call takes your microphone, you leave voice automatically. Audio goes peer-to-peer (WebRTC); the server only connects people. Needs the https:// link (any real host gives you that).

## Play it (quick guide)

1. Host opens the site, enters a name, picks a franchise and taps **Create room**.
2. Tap the room code at the top to copy the invite link and drop it in your group chat.
3. Friends open the link, enter a name, and claim a team in the lobby. The host sets the pace (timers, pool size); the IPL rules are fixed.
4. Host taps **Start auction**. Bid with the big button (or press B on a laptop), jump bids with +50 L / +1 Cr (₹1 Cr is the biggest jump allowed), or tap Pass. Bids rise in the IPL steps: +5 L under ₹1 Cr, +10 L to ₹2 Cr, +20 L to ₹3 Cr, +25 L above that.
5. When everyone is happy, the host taps **End auction**. Everyone builds their XI and submits; the host taps **Start judging**, gets the verdict from ChatGPT or Claude, and everyone else plays the guessing game.
6. Vote on the trade window, trade, run the mini auction, get the final verdict, then start another game in the same room.

## Run it locally

Needs Node 22.13 or newer. Without Turso settings it stores everything in a local SQLite file.

```bash
npm install
npm start
# open http://localhost:3000
```

Friends on the same Wi-Fi can join at `http://<your-laptop-ip>:3000`.

## Host it

It's a single Node process with WebSockets and one SQLite file, so any host that runs a long-lived Node or Docker service works. Don't use serverless platforms (Vercel/Netlify functions); they can't hold the socket connections.

### Option A: Railway (recommended, keeps history)
1. Push this folder to a GitHub repo.
2. In Railway: **New Project → Deploy from GitHub repo**. It picks up the `Dockerfile`.
3. Add a **Volume** to the service mounted at `/data` (the Dockerfile already sets `DB_PATH=/data/auction.db`).
4. **Settings → Networking → Generate Domain**, then share `https://<your-app>.up.railway.app`.

### Option B: Render free tier + Turso (zero cost, keeps history)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Kushyanth04/gavel-ipl-auction)

Tap the button, sign in to Render with GitHub, choose the free plan and deploy.

1. Push to GitHub, then in Render choose **New → Blueprint** and point it at the repo (`render.yaml` is included), or create a Docker **Web Service** manually.
2. Render's free disk is wiped on every restart, and Render restarts free services whenever it likes, even mid-game. So keep the data in a free [Turso](https://turso.tech) database: create one (pick the region closest to your Render server), copy its URL and a token, and set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` on the Render service. Rooms are saved every couple of seconds and on shutdown, and a restarted server reloads them before anyone reconnects.
3. Optional: set `METERED_TURN_URL` for voice across networks (see below).
4. The free service sleeps after 15 idle minutes and takes about a minute to wake. A live game keeps it awake.

### Any VPS / Docker host
```bash
docker build -t gavel .
docker run -d -p 3000:3000 -v gavel-data:/data gavel
```
Put it behind Caddy or Nginx for HTTPS (make sure WebSocket upgrade headers are passed).

## Configuration

| Env var | Default | What it does |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | (none) | Hosted Turso/libSQL database. When set, it's used instead of the local file |
| `DB_PATH` | `./data/auction.db` | Local SQLite file, used when Turso isn't set |
| `ROOM_SAVE_MS` | `2000` | At most one save per room this often (always the latest state) |
| `METERED_TURN_URL` | (none) | Metered Open Relay credentials URL, makes voice work across networks |
| `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` | (none) | Cloudflare TURN key, alternative to Metered |
| `ICE_SERVERS` | Cloudflare + Google STUN | JSON array of WebRTC ICE servers (advanced) |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | (none) | Simpler way to add one TURN server |

### Voice chat on mobile data / different networks
Voice connects directly between phones. That works when everyone is on the same or a friendly Wi-Fi, but phones on mobile data or friends in different places usually need a TURN relay, otherwise the mic light blinks but nobody hears anybody. Pick one (both have free tiers):

**Metered Open Relay (easiest):** sign up at metered.ca, open the Open Relay / TURN section, and copy your credentials URL, which looks like `https://<yourapp>.metered.live/api/v1/turn/credentials?apiKey=<key>`. Add it on Render as `METERED_TURN_URL`.

**Cloudflare Realtime TURN:** in the Cloudflare dashboard go to Realtime → TURN, create a TURN key, and add `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` on Render.

The server fetches short-lived relay credentials and hands them to the browser when someone joins voice. In the voice bar, a dimmed avatar is still connecting and a red one could not connect.

Voice is a full mesh, which is fine for a friend group (up to 12 people).

In-room settings (host, in the lobby): no-bid timer, post-bid timer, extra seconds per rival bidder, break between players, pool size (quick 120, best for up to 5 teams / standard 250 / full), shuffling and uncapped sets. Purse, squad size and overseas limits are the fixed IPL rules.

## Database

libSQL (Turso in production, a local SQLite file otherwise). Tables:

- `room_snapshots`: the full state of each room (squads, bids, trades, votes, lineups, points). Rooms untouched for 14 days are deleted.
- `game_results`: the judge's verdict for every game and stage (mega / mini). Kept.
- `profiles`: player ID, display name, the device id it maps to and a salted scrypt hash of the PIN. Kept.
- `game_history`: one line per player per finished game (team, finish, Round 1 and final points, title, mission and whether it was done, guessing points, scores, biggest buy). Kept.
- `friend_groups`, `group_members`: groups with a join code and their members. Kept; a group is deleted when its last member leaves. 

Forgot PIN: run `node scripts/reset-pin.js <player id> <new pin>` with the same `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` the server uses, then tell them the new PIN.

## Editing the player pool

`src/data/players.js` holds 458 players: everyone in IPL 2027. That is the players retained or traded in by the 10 franchises (17 Nov 2026, minus Marco Jansen, who retired from the IPL on 30 Nov, Mitchell Marsh, who pulled out on 13 Dec, and Liam Livingstone, who retired from the IPL on auction day) plus the official 282-player auction list released on 3 Dec 2026 (minus withdrawals since), with its base prices and capped status. Players who retired (MS Dhoni, Ajinkya Rahane, Marco Jansen, Mitchell Marsh) or opted out (Travis Head, Mitchell Starc, Jacob Bethell, Josh Tongue, and Matt Henry, Lockie Ferguson and Jake Fraser-McGurk for the PSL) are not in it, nor are Harry Brook and Ben Duckett, who are serving pull-out bans, and neither is anyone released who missed the final auction list. Each row is `[name, country, role, bat, bowl, bowlType, batPosition, capped, basePrice, iplTeam]`. Well-known players are hand-rated; lesser-known domestic players get a modest default rating. Player ids are derived from the name, so adding or removing players never breaks saved rooms. `src/data/styles.js` adds batting hand and bowling style for about 270 players; everyone gets a one-line description ("Left-hand top-order batter", "Bowling all-rounder, left-hand bat, left-arm orthodox spin") shown in the auction and sent to the AI judge. Players without a confirmed hand or style get a description from their role and pace/spin tag instead of a guess.

The auction runs the full list by default. One marquee set opens it (with "Mix it up" on, a random 8 of the top 20 capped players, so the opener changes every game); the other capped players are split into role sets of similar strength, so every set has a star or two and the big names keep coming all the way through. About 5 sets of well-known uncapped players (Sooryavanshi, Priyansh Arya, Nitish Rana...) are mixed in after the first 3 capped sets, and the rest of the uncapped come last. With "Mix it up" on (default) the set order and the order inside each set are shuffled every game; the order is drawn in the lobby so everyone can see what's coming, and the host can reshuffle it there. Turn it off for the classic fixed order.

During the auction the host can skip any upcoming set from the Sets tab or skip the remaining uncapped sets in one tap.

Sets follow the real auction order: two marquee sets, then rounds of capped batters, all-rounders, wicketkeepers, fast bowlers and spinners, each followed by the same five categories for uncapped players. Pool sizes: Quick (90 capped + 30 uncapped), Standard (170 + 80, the default) or the full library.


## One game, start to finish

1. **Mega auction**, then everyone builds a Playing XI, then the **first verdict**.
2. The room votes on a **transfer window**: release players for their price back, trade players and cash.
3. **Mini auction** with released players up first. If someone buys a player you released, you can use a **Right to Match** card (up to 2 per team, only if you released someone).
4. **Mini auction starts itself** 3 seconds after every owner taps "I'm ready" (released + starred players if there are any, otherwise the full unsold pool). The host can also start it any time.
5. **Final verdict.** Each verdict pays into the **room table**: the top team gets 10, everyone else loses 1 point for every 3 judge points behind (never below 1). So 1 point behind the winner is 9.5, not a drop to 7, and a blowout shows. The table carries on if you play another game in the same room.

**RTM final raise (IPL style):** if someone buys a player you released, you get 10 seconds to use an RTM card. If you do, the winning bidder gets one final raise. Raise, and you must match the new price or let him go (you keep the card). No raise, and he's yours at the original price.

## Secret missions

Every human owner gets one random mission per game from a pool of 28 (buy 2 uncapped players under ₹50 L each, sign a keeper for ₹10 Cr+, win a player in the last 2 seconds...), checked automatically from what they buy. The auction opens with a 10-second "First player in..." card showing your mission, so nobody misses the first bid (the host can tap Start now). After that it sits in a 🤫 strip above the bid bar: tap to peek for a few seconds. Missions are revealed at the end, and a completed one adds +2 to the room table.

**Removing members:** whoever made a group sees a ✕ on every other member's chip in the Groups card. Removing someone takes them out of the group's season and all-time tables (their games stay in their own history; everyone else keeps the points from where they finished). If the creator leaves, the member who joined first takes over. A removed player can rejoin with the group code.

**Crests:** each member picks one of 10 original crests per group (Yorker, Stumps, Seam, Googly, Helmet, Gloves, Willow, Sixer, Century, Duck) from the Groups card. A pick is locked until that group's current season ends, then you can pick again. Crests are unique in a group while any are free; once all 10 are taken, later members can share. Your crest shows next to your name in the group tables, the season strip, the group room's player lists and season wrapped. Leaving or being removed frees your crest.

## Group seasons

Every 10 games a group plays make a season, and season 2 starts by itself after game 10. A game counts for the group when it's played in the group's room (games from before seasons existed count if two or more members played them together).

- **Season points per game:** by where you finish in that game's points table (bots take places). 1st 10, 2nd 9, last 1, and the places in between spread from 7 down to 1, so gaps are wider in smaller games (10 teams: 10, 9, 7, 6, 5, 4, 3, 2, 1, 1; 6 teams: 10, 9, 7, 5, 3, 1; 4 teams: 10, 9, 7, 1). Every game counts. Tied teams share the higher place; level on season points goes to most wins, then most top-3 finishes. The season table also shows missions done and guessing points, which don't add to season points (they already count in each game's points table).
- **Seasons won:** the all-time group table has a trophy column for seasons won and is sorted by it first, then games won (crown). Trophy always means a season, crown always means a game.
- **Where it shows:** a "Season 1, game 7 of 10" chip in the group room's lobby (gold for the final game), a season strip under the points table on every game's final results, a line on the home Groups card, and the full season table (plus the all-time table and past seasons) in Stats, Groups.
- **Season wrapped:** after game 10 the results show "That's season 1 done" with a Watch season wrapped button. It's a set of slides you tap through: the season in numbers, your own season, then the awards one by one (Ever-present, Biggest buy, Orange Cap for the best squads by total judge score, Steal of the season, Mission master, Purple Cap for the most guessing points, Runner-up) and the champion last, ending on all the awards with a Share image button. It stays under Past seasons.
- **Highlights:** every game's final results show three cards: the biggest bidding war, the steal of the night (the cheapest of the judge's best-buy picks) and the worst overpay (the priciest of its worst-buy picks).

## Computer owners (bots)

**Small rooms always get one:** if 4 or fewer people own teams and there's no bot when the host starts the auction, one joins automatically to keep prices honest. With 5 to 9 human teams, everyone gets a 15-second vote before the first player ("Add a computer owner?"); majority wins, a tie means no bot, and the host can close the vote early. A full 10-team room skips it, and so does any room where the host already added a bot.

The host can add up to 4 bots in the lobby (🤖 Byte Bumrah, Algo Ashwin, Robo Rohit...). Each gets a free franchise and a secret style (star chaser, Moneyball, balanced or wildcard) that is revealed on the results page. Bots don't chase everyone: for each player a bot first rolls whether it's interested at all (stars draw the Star chaser, Moneyball sits out pricey names, an empty role raises the odds, weak players get skipped early), takes at most one or two marquee names, and paces both its purse and its squad slots to how far the auction has got, so there's money left for later sets. If it's running out of players to reach 18 it takes what comes. When interested it works out a private maximum from the ratings, a random swing, how much its squad needs that role and how much purse it has left, and spends up if it's sitting on spare money late on. It bids up to that limit (now and then with a jump bid) and drops out as soon as a human goes past it, passes quickly on players it doesn't want, keeps money back to finish its squad, submits its XI automatically, doesn't vote, and only accepts trades that clearly favour it.

## Extras

- **Game clock and host hand-over:** a clock in the top bar shows how long the game has run, and the results show time per stage. 👥 in the top bar lists everyone; the host can make someone else host, and if the host is offline for 30 seconds anyone can take over, after a minute it hands over by itself, and the original host gets it back when they return (unless they handed it over on purpose).
- **Everyone's XI:** while people finish their XIs and while the judge works, every submitted XI is shown to the whole room.
- **Getting your seat back:** the same phone and browser rejoin automatically. On a different phone or browser, open the room link and tap your team under "Already playing in this room?" (or join with the same name). Only seats whose owner is offline can be taken back.
- **Awards** on every results page: best pick of the auction, most overpaid, biggest bidding war, Moneyball (best score per crore) and best Impact Player call, each with the owner, team, player and a one-line reason.
- **Emoji reactions:** tap 😀 (bottom right) to send 🔥 😂 💸 😱 👏 🤡. One per person every 2 seconds, repeats stack into a counter, max 6 on screen, and 🙈 hides them.
- **Team card:** "Share my team card" on the results page makes an image of your XI, score, rank and points, ready for WhatsApp (shares on phones, downloads on desktop).

## Project layout

```
src/server.js          Express + Socket.IO, room registry, event handlers
src/db.js              Turso/libSQL persistence: room snapshots, results, player profiles and history
src/game/room.js       Auction state machine: timers, bids, passes, host controls, lineups
src/game/sets.js       Builds the auction order (marquee + role sets)
src/game/lineup.js     XI / impact validation and auto-pick
src/game/judge.js      Copy/paste judge prompt + reply parser, built-in scorer
src/game/quiz.js       Guessing game questions and scoring
src/data/players.js    Player pool
src/data/styles.js     Batting hand, bowling style and the one-line description
src/game/seasons.js    Group seasons: table, awards, the wrapped slides' data
src/game/crests.js     Group crests: the 10 crests, pick-and-lock rules
public/                Vanilla JS client (no build step)
test/sim.js            3-bot end-to-end simulation (auction, trades, mini auction, restart, voice signalling)
test/judge.test.js     Prompt, reply parser, gap points, guessing game
test/desc.test.js      Every player has a description line, and it reaches the judge prompt
test/seasons.test.js   Seasons of 10, points, awards, old games included, highlights
test/bots.test.js      1 human + 3 bots, full quick auction
test/autobot.test.js   automatic bot for small rooms, bot vote, skip-set vote
test/persist.test.js   restart mid-auction and come back; player IDs, PINs and history
```

`npm test` runs them all.

---

© 2026 Kushyanth

## Saving bandwidth and the wake-up screen

Render's free plan includes 5 GB of outbound bandwidth a month, and its proxy doesn't pass WebSocket
compression through. So the game does its own: phones get only the parts of the game state that
changed since the last update, deflate-compressed (`sd`/`sz` events, rebuilt in `public/app.js`;
`test/delta.test.js` checks the result always equals the full state). That's about 20x less than
sending the whole state on every bid. Pages, scripts and the player list are gzip/brotli
compressed. The server logs one "Bandwidth:" line an hour with what it sent. Phones keep an offline copy of the page (`public/sw.js`), so it opens
straight away even while the free server sleeps, and shows "Warming up the auction room…" until
the server answers. When a new version is live, a phone with an older copy reloads once.

## Game recap

After the final verdict, "Share game recap" makes a picture of the night: champion, 2nd and 3rd,
steal, biggest bidding war, worst overpay and your own finish.
