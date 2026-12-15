# Pro Clubs Bot v2.4.1 — EA defensive stats update

This update is based on the supplied v2.3.0 source. It adds EA match-event parsing for tackles won and interceptions, reads EA’s explicit per-match `redcards` field when present, and adds manager-entered red-card corrections for saved friendly matches.

## New command

- `/ea redcard match_id player count` — managers can set the total red cards for a player in a saved **friendly**. Use `/ea results` to see saved match IDs. Set `count:0` to remove a manually entered red card. The value is stored separately and survives subsequent EA syncs.

## Defensive stat handling

- Tackles won: decoded from EA event ID `0` when event aggregates are present; otherwise falls back to `tacklesmade`.
- Interceptions: decoded from EA event ID `6` (or the named EA field if supplied).
- Red cards: uses EA’s explicit `redcards`/`redCards` field. The uncertain event ID `96` is deliberately not treated as a red card automatically because community research reports it can also represent severe fouls. Managers can correct/enter the red card with `/ea redcard`.

## Fantasy points helper

The EA feature exports `fantasyPoints(player)` using: goal +5, assist +3, every 5 tackles +2, every 3 interceptions +2, red card -3. This source version does **not** include the complete four-pick fantasy commands/leaderboard workflow; those commands were not present in the supplied v2.3.0 archive.

## Install/update

1. Back up your existing folder and `club.db`.
2. Replace the bot source with this release (keep your existing `.env` and `club.db`).
3. Run `npm install`.
4. Run `npm run deploy` to register the updated `/ea` command.
5. Restart with `npm start`.

Existing databases are upgraded automatically when the bot starts. Never share your `.env` or Discord bot token.

EA endpoints and event mappings are unofficial and may change.
