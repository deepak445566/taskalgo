# ParikshaHub

A recruitment exam from application to result: form, fee, seats, admit cards, answer sheets, answer key objections, marks and messages. Built with Next.js, TypeScript, PostgreSQL and Prisma.

This is a demo. The board, the payments and the messages are not real.

## Start

You need Node.js 22 or newer. PostgreSQL comes with the npm packages, so you do not install it yourself.

```bash
npm install
npm run dev
```

The first start creates `.env` with random passwords, prepares the database, adds 300 made-up candidates, and starts the website and the background worker. Then open http://localhost:3000.

| Login | Where | What to type |
| --- | --- | --- |
| Admin | `/admin/login` | The password printed in the terminal (also in `.env`) |
| Demo candidate | `/login` | `PH9000000001` to `PH9000000300`, password `demo1234` |

To use your own PostgreSQL, set `DATABASE_URL` and `LOCAL_POSTGRES=0` in `.env`. To start again from zero, stop the app and delete the `.data` folder and `.env`.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | All tests, in a separate database that is emptied each time |
| `npm run build`, then `npm start` | The faster production version |
| `npm run worker` | One more background worker, while the app is running |
| `npm run typecheck`, `npm run lint` | Code checks |

## Put it on Vercel

1. On vercel.com choose **Add New > Project** and import this repository. The first build stops, because it has no database yet.
2. In the project open **Storage**, create a **Neon** database and connect it to the project. That sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. Under **Settings > Environment Variables** add the settings below.
4. Press **Redeploy**. The build creates the tables and, the first time, the demo data.

The website should run close to the database. `vercel.json` says `cle1`, which is next to Neon's AWS US East 2 (Ohio). For another region, change it there.

### Settings

| Name | Value |
| --- | --- |
| `SESSION_SECRET`, `GATEWAY_SECRET` | Two different long random texts |
| `ADMIN_PASSWORD` | The password for `/admin` |
| `APP_URL` | Only for your own domain, with `https://` in front |

Vercel has no process that is always running, so there the background work is done after each visit (`lib/background.ts`). If nobody opens the site, messages wait for the next visitor. Results still appear at the right minute, because that is checked on every read.

## Try the whole exam

Log in as admin and follow the steps on the Overview page:

1. **Applications**: approve or refuse the fee waivers.
2. **Centres and admit cards**: run the allocation, then release the cards.
3. **Answer sheets**: press "Send demo sheets", correct the unreadable ones, mark the rest absent.
4. **Answer key**: publish the provisional key. Candidates can now object and pay ₹100.
5. **Objections**: decide them, then publish the final key.
6. **Results**: calculate, then publish now or at a chosen minute.

## How the important rules are kept

| Rule | How | Code |
| --- | --- | --- |
| The fee is taken once | One bill per application (unique in the database). Callbacks, repeated callbacks and status checks all go through `settle`, and only the first has an effect. | `lib/payments.ts` |
| A refund is paid once | One refund per payment (unique), saved together with the decision | `lib/objections.ts` |
| No centre is overfilled | Every real seat is a row. There is no row for one person too many. | `prisma/schema.prisma` |
| The same data gives the same seats | The allocation uses no clock and no random numbers | `lib/allocate.ts` |
| A sheet is counted once | Unique sheet number, and one accepted sheet per candidate | `lib/sheets.ts` |
| A new key reaches every shift | One key version always contains all three shifts | `lib/results.ts` |
| No result before the minute | Every read checks the publication time | `lib/results.ts` |
| Corrections are visible | Each one is a new revision with a reason. The database refuses edits to old marks. | `prisma/migrations/0002_guards` |
| An old admit card is invalid at once | The QR code opens a page that checks the database | `lib/cards.ts` |
| Nobody gets a message twice | Unique candidate + message + channel. A lost SMS is followed by WhatsApp. | `lib/notify.ts` |

## Decisions where the brief was open

- **Seat order:** candidates with accessibility needs first. Then everybody's first district, then second, then third; inside each round the earlier application wins. If all three are full, any district with a suitable seat.
- **No suitable seat left:** the candidate is reported to the admin, never put in a wrong kind of seat.
- **Standard deviation:** the population formula, because the whole shift is counted and not a sample.
- **Tie after marks, wrong answers and date of birth:** the earlier application goes first.
- **Fee waiver:** the candidate asks, the board decides, and nothing is billed until then.
- **When results wait:** provisional marks do not wait for unreadable sheets. Final marks do, because one sheet changes the average of its whole shift.
- **Objection paid after the window closed:** refunded automatically.

## What is not included

- Separate services, a message broker, Redis and containers. This is one app with one worker and one database.
- A separate store for files. Photos and admit cards are in the database, which is simple but too heavy for 9 lakh candidates.
- Reading real scanned images. Sheets arrive as CSV text.
- Recruiting departments and their notifications. A candidate is only "selected" or "not selected", by rank.
- Offline attendance from centres. The admin marks absentees instead.
- Proof at full size. It has been tried with hundreds of candidates, not 9 lakh.
- The SMS limit of 100 a second holds for one worker. Two workers could together send more.
