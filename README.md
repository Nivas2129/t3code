<h1 align="center">Chief of Staff</h1>

<p align="center">You talk to one thread. It runs all the others.</p>

<p align="center">
  <img src="./.github/readme/chief-of-staff.jpg" width="100%" alt="The Chief of Staff asks which order amount should get free shipping, with $50, $75 and $100 as one-tap answers" />
</p>

> [!IMPORTANT]
> This is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with or endorsed by T3 Tools, Inc. For the official app, go to [t3.codes](https://t3.codes).

## How it works

```
You
└─ Chief of Staff          one thread for everything
   ├─ Lead: storefront     one lead per project
   │  ├─ thread            the threads do the work
   │  └─ thread
   └─ Lead: api
      └─ thread
```

- **Say it once.** Name five projects in one message, and each lead gets its part.
- **It asks only when it needs you.** Questions come back to one place, with one-tap answers.
- **Watch every thread live.** Running threads sit side by side, and you can reply to any of them.
- **Set how far a lead goes.** Report, commit, push or open a pull request, chosen per project. A lead never merges unless you ask.
- **Start where you left off.** The first run brings in your accounts from T3 Code and the last 24 hours of chats from T3 Code, Claude Code and Codex.
- **Learn anything you want to understand.** A teacher works through it with you, with code that runs, and asks again before you forget.
- **Link a friend.** Your Chief of Staff can ask theirs. Only messages cross over, encrypted between the two apps.

It runs on the agents you are already signed in to, such as Claude Code and Codex, and keeps everything else T3 Code does.

Read more: [Chief of Staff](./docs/user/chief-of-staff.md) · [Learn](./docs/user/learn.md) · [People](./docs/user/people.md)

## Run it

You need one agent installed and signed in.

**On a Mac with Apple silicon:** [download the app](https://github.com/Nivas2129/t3code/releases/latest), unzip it and move it to Applications. macOS blocks it the first time; choose **Open Anyway** in **System Settings › Privacy & Security**.

**From source:**

```sh
curl -fsSL https://vite.plus | bash
git clone https://github.com/Nivas2129/t3code.git
cd t3code
vp i
vp run dev --home-dir ~/.chief-of-staff-dev
```

Open the pairing URL it prints. To build the Mac app (Apple silicon) into `release/`:

```sh
node scripts/build-desktop-artifact.ts --platform mac --target zip --arch arm64
```

To link with a friend, you both need an address you can reach: Tailscale, or your own copy of the small [mail relay](./infra/ally-relay/README.md).

## License

The source code is under the [MIT License](./LICENSE). T3 Code and its logos are trademarks of T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md). The crew is fan art, and the characters belong to their creators.
