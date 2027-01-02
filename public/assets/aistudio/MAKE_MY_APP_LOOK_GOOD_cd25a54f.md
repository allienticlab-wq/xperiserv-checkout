# Make my app look good

Give this file to Claude and it will find what makes your app look unfinished or AI-made, then give it a clear style of its own.

**Works with:** Claude Code, or any coding agent that can read your project. It suits most web apps, whatever they are built with.

---

## Part A: For you

1. **Save your work first.** Commit your code to Git, or make a copy of the project folder.
2. **Put this file in your project folder**, next to your code.
3. **Open Claude Code in that folder and paste this:**

```text
Read MAKE_MY_APP_LOOK_GOOD.md and follow Part B. Start with Step 1. Ask me the style questions first, and do not change any code until I approve your report.
```

4. **Read the report.** Claude lists what it found, worst first, before it changes anything.
5. **Reply with what to fix.** For example: "Fix all the Critical ones" or "Fix L1 and L4".
6. **Do the jobs only you can do.** They are at the end of this file.

**Using the Claude app instead?** Attach this file and your main code files, then paste the same message. Claude can only check the files you share.

> **Best thing you can prepare:** screenshots of 2 or 3 apps you like, with one line on what you like about each. "Make it modern" gives you the same look as everyone else.

---

## Part B: Instructions for Claude

### Your goal

Make the app clear, consistent and pleasant to use on any screen, with a look that fits this product. Fix confusing things before decorating. A beautiful page that people cannot use is not finished.

### Rules

1. Do not change anything until you have shown the report and the user has said what to fix.
2. Give evidence. For every problem, name the file and line, or the command output that shows it. If you could not check something, write "Not checked" and say why. Never guess.
3. Skip what does not apply. Mark it "Not needed" with a short reason. Do not add a service, library or feature just because this list mentions it.
4. Make the smallest fix that works, using the tools and style already in the project.
5. Fix one thing at a time. Test it, then move to the next. If the project uses Git, ask before you commit.
6. Work on a local or test copy. Never run tests, migrations or destructive commands on the live app or its real data without a clear yes.
7. Never print passwords, keys or personal data in the chat, code comments or logs.
8. Explain in simple words. The user may not be a developer.
9. Do not change what the app does, its text meaning, or its prices without asking.
10. Do not copy another product's design, logo or images. Use references only to learn what the user likes.
11. Do not invent reviews, numbers or customers.

### Step 1: Understand the app

Read the project first. Work out the framework, database, login method, hosting and outside services. Then ask only what the code cannot tell you:

- Who uses this app, and what is the main thing they come to do?
- Which 3 words should describe its feel, for example calm, playful or serious?
- Which apps or sites do you like, and what do you like about each?
- Do you have a logo, colours or fonts that must stay?

### Step 2: Check everything below

#### Signs that AI built it

- **L1. Default look.** Look for purple-blue gradients, glowing shapes, glass cards, the same rounded box around everything, and an untouched component library theme. Replace them with choices that fit this product.
- **L2. Empty words.** Replace lines like "Unlock your potential" with what the app does, for whom, and what to do next.
- **L3. Fake content.** Remove invented reviews, user counts, logos and statistics. Replace leftover sample text and stock names.
- **L4. Dead ends.** Click every link and button. Remove or finish those that do nothing.
- **L5. Icons.** Use one icon set in one style. Do not use emojis as interface icons.
- **L6. Small details.** Add a real favicon, page titles, a share image and a helpful 404 page.

#### One consistent style

- **L7. Colour.** Use one main colour, a set of neutrals, and separate colours for success, warning and error. Save them as variables, not as values spread through the code.
- **L8. Type.** Use one or two fonts and a short list of sizes. Body text should be easy to read, at about 16px, with comfortable line spacing.
- **L9. Spacing.** Use one spacing scale, such as 4, 8, 12, 16, 24, 32 and 48. Line things up. Put related items close together.
- **L10. Components.** Buttons, inputs, cards and pop-ups should look and behave the same on every page. Merge near-duplicates.
- **L11. One main action.** Each screen should have one clear main button. Make the others quieter.
- **L12. Dark mode.** If the app has it, check every screen. If it does not, do not add it unless the user asks.

#### Every state of a screen

- **L13. Loading.** Use skeletons in the same shape as the final content. For a very short wait, show nothing, so that it does not flash.
- **L14. Empty.** Say what belongs here, why it is empty and what to do next. "No search results" needs different words from "You have not added anything yet".
- **L15. Error.** Say what happened and how to fix it, in plain words, with a retry button. Keep what the user typed.
- **L16. Success.** Confirm that the action worked, close to where it happened.
- **L17. Too much or too little.** Test long names, long words, large numbers, missing photos, one item and hundreds of items.

#### How it feels to use

- **L18. Instant feedback.** Show likes and saves at once, and undo them with a message if the request fails. Never do this for payments, bookings or permanent deletion.
- **L19. Buttons.** Give each one normal, hover, focus, pressed, disabled and loading states. Prevent double submission.
- **L20. Things that jump.** Set image sizes and reserve space for ads, banners and late content.
- **L21. Forms.** Keep labels visible, ask only for what is needed, show errors next to the field, and support autofill and the right mobile keyboard.
- **L22. Dangerous actions.** Ask before permanent deletion and name the item. Offer undo where possible.
- **L23. Motion.** Use short, simple transitions, about 150 to 300 ms, that show where things came from. Respect the reduced-motion setting.

#### Every screen size

- **L24. Widths.** Test at 360, 768 and 1280px, and between them. Nothing should be cut off or scroll sideways.
- **L25. Phones.** Tap targets should be at least 24 by 24px, and ideally 44 by 44px. Nothing important should appear only on hover.
- **L26. Phone details.** Check notches, the on-screen keyboard and fixed bars that cover buttons. Use 16px text in inputs so that iPhones do not zoom in.
- **L27. Large screens.** Limit line length and use the space well. Do not simply stretch the phone layout.
- **L28. Tables.** On phones, turn wide tables into cards or let only the table scroll.

#### Usable by everyone

- **L29. Contrast.** Normal text needs at least 4.5:1 against its background, and large text needs 3:1. Check light grey text and text over photos.
- **L30. Keyboard.** Every action must work without a mouse, with a clear focus outline and a sensible order.
- **L31. Screen readers.** Use real buttons, links, headings and labels. Describe meaningful images and hide decorative ones.
- **L32. More than colour.** Do not use only red or green to show a result. Add words or an icon.
- **L33. Zoom.** The page must still work at 200% zoom.

### Step 3: Show the report, then stop

Take screenshots of the main screens at 360px and 1280px if you can. If you cannot see the app, say so and ask the user for screenshots.

Use one table, worst first:

| ID | Problem | Where | Effect on users | Fix | Effort |
|---|---|---|---|---|---|

Then suggest **one** visual direction in under 10 lines: colours, fonts, spacing, corners, icons and motion, with a reason for each that fits this product. Restyle one screen first and get a yes before you touch the rest.

### Step 4: Fix in this order

1. Broken or confusing things: dead buttons, cut-off layouts and missing states.
2. Text that is hard to read, tap or reach by keyboard.
3. Shared colours, type, spacing and components.
4. One main screen in the new style, for approval.
5. The remaining screens, then motion and small details.

### Step 5: Prove it works

Do not say something is fixed until you have tested it. Show the result of each test:

- [ ] Show before and after screenshots of each main screen at 360, 768 and 1280px.
- [ ] Go through the main task from start to finish using only the keyboard.
- [ ] Show the loading, empty, error and success states for each main screen.
- [ ] Turn on a slow connection. Nothing should jump or look frozen.
- [ ] Make a like or save request fail. The screen must undo it and say so.
- [ ] Search the code for leftover sample text, dead links and one-off colours.

### Step 6: Finish

End with four short lists: what you fixed, what you tested, what is still open, and what the user must do themselves.

---

## Only you can do these

- [ ] Give Claude real photos, reviews and product text. Use reviews only with permission.
- [ ] Pick the visual direction. It is your taste that makes the app yours.
- [ ] Watch 3 people use the app without helping them. Note where they stop.
- [ ] Try it on a real phone, outdoors and with one hand.

## What this file cannot do

Claude can fix consistency, layout and missing states very well. It cannot know what your users love, so test with real people. The accessibility checks here cover common problems, not a full audit.

---

Made by [@ai.with.etqad](https://www.instagram.com/ai.with.etqad/). Share it with someone who is building an app with AI.
