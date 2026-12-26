# Chief of Staff

You talk to one thread, the Chief of Staff. It passes work to a lead per project, and each lead runs that project's threads. Leads plan, check and report; their threads do the work.

When the chief or a lead has a long conversation and hears nothing for over an hour, its next turn starts a fresh session with the recent messages instead of reading everything again. The thread keeps its full history, and threads that were running when the app quit still report back.

## Cards above the text box

You don't have to read the whole chat to keep up. Whatever waits for you lies above the text box as a stack of cards, brought by the character who leads the project: first what only you can decide or do, then new results, the longest waiting on top. The top card stays until you have dealt with it.

- **Done** tells the chief you did your part. **Got it** and **Dismiss** take a card away. **Reply** and **Answer** send your words to whoever asked. The card leaves as soon as you choose. For a moment **Undo** takes a ready-made answer back before it is sent.
- A card whose next step is a merge shows the pull request's checks and the branch it goes into. **Merge** asks once more before it merges. The card then stays until you choose **It's live**.
- Pull requests that only have to be merged share one card, described below.
- **Later** puts a card behind the others. Choose a face behind the stack to bring its card to the front.
- The arrow in the corner folds the stack away until something new turns up.
- Choose a title to go to the message behind it. The chat keeps everything.

The number next to **Chief of Staff** in the sidebar says how many of its cards need you. Cards are not in the mobile app yet.

## Merge from one list

Every open pull request your threads work on is on one card, **Pull requests ready to merge**, the safest on top. Each line says what people get from it, how risky it is, whether its checks pass and which branch it goes into. **Merge** asks once more, then merges. **Show the whole list** also has those that have to wait, with the reason: one that builds on another waits until that one is in. Pull requests nobody touched for three days are at the end.

The leads write what each one brings and how risky it is. Without that, a line shows the pull request's own title, and **Ask the leads** at the end of the list has them fill it in.

When ten or more wait in one project, its lead opens new ones only for what you ask for by name. Anything else it finds comes to you as a short list to choose from.

## Quiet updates

A chief hears from its leads all day. Its replies to them fold to one line, which you can open, unless the reply asks you something or its card is still open. The newest reply and every answer to your own words stay in full.

## Follow what you asked for

Under the chief's reply, a line for each project it passed your message to says how that stands: working and on what, needs you, or done. Choose it to open the thread. **Stop** ends that request alone: the lead goes on with its other work, and nobody asks you about it again.

Long replies show the answer first; **Show the rest** opens the details. **Say it simply** under a long reply asks for it again in short, everyday words.

## What work costs

A finished line under the chief's reply shows how long the work took and what it cost. In any chat, the details panel has a **Cost** row with the share its helpers used; choose what the panel shows to hide it. Both use the providers' API prices, so a subscription may already cover it. They count accounts you allowed [usage](./usage.md) to read, and leave out what the chief and the lead themselves used. A lead's or chief's own chat shows theirs.

With Claude, two things keep the cost down:

- A lead gives routine work, such as small exact edits, copy, look-ups and running checks, to a worker on Sonnet. Features, unclear bugs, design, reviews, and anything about money, sign-in or data stay on the lead's own model. A model you name always wins.
- The helpers a thread starts run on Sonnet too, unless it picks a stronger model for a review or a hard problem.

To use Haiku instead, or keep everything on the thread's model, change **Model for helpers and routine work** in the Claude instance under **Settings → Providers**.

## Skills for a job

If you have the pstack plugin in Claude Code, a lead can have a worker follow one of its skills when it fits the job, such as `tdd` for a bug a small test can show, or `interrogate` for a hard look at a risky change. Name one in your message to have it used.

## What the chief remembers

Tell the chief a rule once, such as "pull requests in shop always go into staging" or "never message me on weekends". It writes the rule in its notebook and shows **Noted** under its reply, with **Undo** if it got that wrong. The notebook stays when the conversation is shortened or starts over.

Choose the chief's name above the chat, or **Notebook** next to the title, to read everything it keeps to. You can change a line, cross it out or add your own there. A line about one project also goes to that project's lead with each job.

When you say no on a card, such as "leave it" or "skip this", the chief notes that too, and the project's lead sees it before it asks again. "Later" or "not now" is not a no. The last six are kept.

Only your own words go into the notebook, never a lead's report or a message from someone you're linked with. Lines that look like they hold a password, key or card number are refused. Each chief has its own notebook, and there is room for about 40 short lines. The notebook is not in the mobile app yet.

## Work and personal apart

With one Chief of Staff, everything goes through one chat. To split it, choose **Add another Chief of Staff** on the Overview or in the command palette. Each has its own chat, projects, and account and model.

- The faces at the top of the sidebar switch between them. The sidebar, Overview, Inbox and Live show the one you picked, and the number next to the other says how much waits for you there. Search still finds every thread.
- The first one keeps your current chat and has every project you don't give to someone else. A project you add goes to whoever is on screen.
- A new account applies to the chief, its leads and the threads they start from then on. A project with its own default model keeps it. Threads that already exist stay on their account.
- Each knows only its own projects. Ask one about another's project and it passes your message on; the answer comes in the other's chat.
- Messages from people go to the first one.

Remove one the same way: its chat is archived and its projects go back to the first.

## Overview, Inbox and Live

- **Overview** shows who needs you, who is working and what finished. Choose a character to hear its result and tell it what's next.
- **Inbox** goes through what needs an answer, one at a time.
- **Live** has everything you have going on. **Jobs** is the page to start with, see [Jobs](#jobs). **Watch** puts every running thread side by side, with a reply field under each. Scroll for the rest; the number keys reach the first nine. **Day** shows the same work on a time line, with the time threads waited for you.

## Jobs

**Jobs**, the first page of **Live**, answers what is going on in one look.

- **Yours** is what only you can move on: questions, things to do, pull requests ready to merge, and what a merge left you to do, such as a deploy or a restart. **Done** ticks one off. The leads write those steps with the pull request, and the merge list shows them before you merge.
- **Under way** has a line for each job. Its light began when you asked and ends now, so the ones that take long stand out. Below the title is what the agent does at the moment, or what it waits for. A request whose lead is still busy with another has no light yet.
- **Finished** keeps the results of the last three days, in the chief's words. Choose one to read it in full, or find one by a word in it.

### Builds and tests take turns

Agents of different projects used to start their builds and test suites all at once and slow each other down. Now they put heavy commands in one line for the whole computer. The next one starts when there is a place and enough processor, memory and disk for it, and the page says what it waits for. When the computer stays busy with other things, one job still goes ahead after five minutes.

Point at a job for **Next**, **Start now** and **Stop**. **Hold new ones** lets the running ones finish and starts nothing else until you let them. You can also ask the chief. How many run at once, and whether they take turns at all, is under **Settings → Threads → Builds and tests**.

What you start yourself in a terminal doesn't wait. This is not available on Windows yet.

## When an account runs out

If you have two accounts with the same provider, choose under **Settings → Threads → Backup account** where work goes on when one runs out. Threads that stopped at the limit continue by themselves, and return the same way when the other one runs out. Without a backup, the card of a stopped thread offers **Switch to** the other account, once or always.

## After work

Choose the flag next to a project's name to say how far its lead goes when a thread finishes: report, commit, push, or open a pull request, with or without a review by a second worker first. A review goes three rounds at most, even if you asked to go on until nothing is found: after that only something serious, such as wrong results or lost data, gets another, and you get the rest as a list. **Pull requests go into** names the branch, if it isn't the default one; your first merge from a card fills it in. **Do this in every project** copies the rule. What you ask for in a message wins over the rule. A lead never merges, force-pushes or pushes to the default branch unless you ask.

## Bring in another T3 Code

To move your accounts and recent chats over from T3 Code on this computer, see [From T3 Code](./welcome-page.md#from-t3-code).

Threads in another T3 Code app, on this machine or another, can show up here too:

1. In the other app, open **Settings › Sharing & access** and create a pairing link.
2. Here, open **Settings › Environments › Add environment** and paste its address and code.

Its threads join the Overview, Inbox and Live, where you can answer them. Its projects have no lead, so telling one what's next opens a new thread there with your words in the composer.
