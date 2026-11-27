# KZ Dashboard

A dashboard for Counter-Strike 2 KZ. Browse maps and servers, check world records, and track player progress in Classic (CKZ) and Vanilla (VNL).

[Open the live dashboard](https://ckz-dashboard.vercel.app)

## Features

- Search maps and courses by tier with separate TP and Pro filters.
- Compare course times, global ratings, and who holds the most world records.
- View player profiles, personal bests, and completed or unfinished courses.
- Find community servers and check who's playing.

## Screenshots

### Home dashboard

![Personalized homepage with CKZ rating, map roulette, activity calendar, top runs, and map completion progress](docs/screenshots/home.jpg)

### Maps directory

![Map browser with workshop previews and CKZ, VNL, TP, Pro, and tier filters](docs/screenshots/maps.jpg)

### Leaderboards

![Global player ratings and world record holder rankings side by side](docs/screenshots/leaderboards.jpg)

## Running locally

```bash
git clone https://github.com/lukewae/kz-dashboard.git
cd kz-dashboard
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). See [`.env.example`](.env.example) for optional Steam configuration.

Built with Next.js and TypeScript. Game data comes from the [CS2KZ API](https://docs.cs2kz.org/api/).
