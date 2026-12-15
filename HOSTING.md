# Keep the bot online 24/7

The bot only runs while `npm start` is running. To keep it online when your PC is off, it has to run on
another machine that is always on. Three ways:

| Option | Cost | EA results/stats | Notes |
|---|---|---|---|
| **A. Small cloud server (VPS)** | a few dollars a month | **may be blocked by EA** (see below) | Always on, easiest to leave alone |
| **B. An always-on machine at home** (old laptop, mini PC, Raspberry Pi) | the hardware + electricity | works best (home internet) | Needs stable power and internet |
| **C. Your own PC** | free | works | Only online while the PC is on |

## About EA and cloud servers
EA's Pro Clubs data is unofficial and EA often blocks cloud/data-centre IP addresses (you get `403` or timeouts).
Everything else in the bot (availability, lineups, pings, Player of the Night, profiles) does not depend on EA and
works from any server. So: try a cloud server, run `/ea check` in Discord, and if it says EA refused (403), either
move the bot to a machine at home (option B) or accept that automatic results won't work from the cloud.

## Setting up on a Linux server (Ubuntu or Debian)
1. Get a small VPS (1 GB of RAM is plenty) from any provider and log in over SSH.
2. Install Node.js 22 or newer:
   ```
   sudo apt update && sudo apt install -y curl unzip
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   node -v
   ```
   `node -v` must show v22.13 or newer (the bot uses Node's built-in database).
3. Copy the bot folder to the server (WinSCP or FileZilla: drag the folder across; or `scp -r`).
   Include your `.env` and `club.db`. Do NOT copy `node_modules`.
4. In the bot folder on the server:
   ```
   npm install
   npm run deploy
   sudo npm install -g pm2
   pm2 start index.js --name pro-clubs-bot
   pm2 save
   pm2 startup
   ```
   `pm2 startup` prints one more command. Copy and run it, then run `pm2 save` again. That makes the bot start
   by itself after a reboot.
5. Check it: `pm2 logs pro-clubs-bot` should show `Logged in as ...`.

**Important:** stop the bot on your own PC before starting it on the server. Two copies with the same token
both answer every command, so everything would post twice.

## Updating later
Upload the new files over the old ones (keep `.env` and `club.db`), then:
```
npm install
npm run deploy
pm2 restart pro-clubs-bot
```

## Backups
`club.db` holds everything (players, availability, lineups, awards, results). Download a copy now and then.

## Home machine instead
The same steps work on a Raspberry Pi or any always-on Linux machine. On an always-on Windows PC you can run
`npm start` in a window, or use Task Scheduler to start it at login. Do not let the machine sleep.
