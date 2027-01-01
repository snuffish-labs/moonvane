# Keep a surface as a template

A template is a surface you saved to start from again, such as the chart that showed last week's late orders. Claude
hears of your templates as a session starts, and you can start from one yourself. You save a surface you have, or
[make one with Claude](#make-one-with-claude) from nothing.

## Save a surface

1. Press **Save as template** under the surface, on the stage or in History's preview.
2. Give it a name. It starts as the surface's title.
3. Under **When to use it**, write a line on what it shows and what it is for. Claude reads that line to know when the
   template fits.
4. Under **Keep it in**, pick a shelf: the project's, which goes along with the repository when you commit it, or
   **Yours, in every project**.
5. For a surface with data, leave **Leave out its data** on to keep the layout alone: the template then asks for the
   content when it is used. Turn it off to keep this case's numbers as an example.
6. Press **Save** (↵). A line beside the button says where the template went.

![A surface with late orders as bars, and over it the sheet Save as template with a name, when to use it and a shelf](images/template-save.png#gh-dark-mode-only)
![A surface with late orders as bars, and over it the sheet Save as template with a name, when to use it and a shelf](images/template-save-latte.png#gh-light-mode-only)

When the shelf has a template of that name, the sheet says so:

- **Update it** puts the new one in its place. The one before goes to the system's trash, where you can get it back.
- **Keep both** saves a second one, and its file gets a number. Nothing is written over.

From a session in a worktree MoonVane made, the project's shelf is the worktree's, such as **shop-web @ late-orders**. The
template is there for this session at once, and for the repository's other sessions
[once the branch is merged](#use-a-template-in-a-worktree). Pick **Yours, in every project** to have it everywhere right
away.

## Make one with Claude

You don't need a surface to begin. In the Library (⇧⌘Y):

1. Press **New template**, or run **Make a template** from ⌘K.
2. Say what the template should show, such as "A week's late orders, as bars a day". The line under the box names the
   folder Claude works in, and **Another folder** picks one.
3. Press **Ask** (⌘↵). Claude draws it at the right, and may ask you something first.
4. Say what to change, or change it yourself under **Source**. The picture follows.
5. With **Try it with** over the picture, see it with other data that Claude made up for it.
6. Press **Name and save** (⌘S), and give it a name, a line on when to use it, and a shelf.

![The view for making a template: its steps, the talk with Claude, and the picture at the right](images/template-make.png#gh-dark-mode-only)
![The view for making a template: its steps, the talk with Claude, and the picture at the right](images/template-make-latte.png#gh-light-mode-only)

It is a draft until you save it, and no session hears of it. **Start from a surface**, at the foot of the view, lets you
begin from a surface in your last session, another live session or a template you already have (previewing it on the
right first, with **Put mine back** if you already had a drawing). **Finish later** (Esc) leaves it on the Library's
**Drafts** shelf, where ↵ opens it again. Delete there moves it to the system's trash.

**Show as a session** goes to the same draft and the same talk as a session, with the chat large and the draft on its
stage. **Show as a view** (⇧⌘Y) goes back. **Start over**, on the stage, begins a new draft with a talk of its own, and
the old one stays in Drafts.

## Use a template in a session

1. Open the **Templates** tab on the stage, or type `/templates` in the message box (add a word to filter), press ⇧⌘G, or run **Open Templates on the stage** from ⌘K even before the session has any surface. It shows the project's templates and your own, each as it looks.
2. Go to a card with the arrows or a click. **Filter** narrows them by name and by when to use them.
3. Press **Use here** (↵). Claude gets asked for that surface, with what this session is about in place of the
   example's content.

![The stage's Templates tab, with a project's templates and your own as cards, and Use here on the marked one](images/template-use.png#gh-dark-mode-only)
![The stage's Templates tab, with a project's templates and your own as cards, and Use here on the marked one](images/template-use-latte.png#gh-light-mode-only)

**Use in a new session**, under **More** and in a card's right-click menu, starts a session in the same folder with it.

### Use a template in a worktree

In a session whose folder is a worktree MoonVane made, the tab shows what only its branch has in a group of its own, over
the repository's templates and yours.

![The Templates tab in a worktree: Late orders by week under Only on late-orders, then shop-web's templates](images/template-worktree.png#gh-dark-mode-only)
![The Templates tab in a worktree: Late orders by week under Only on late-orders, then shop-web's templates](images/template-worktree-latte.png#gh-light-mode-only)

- **Only on late-orders** has the templates you saved or changed on the branch. To give them to the repository's other
  sessions, commit them and merge the branch.
- **After a merge on GitHub or Azure DevOps** the group stays until you pull in the repository's own folder: MoonVane
  compares the worktree with the files there. So does a template that others merged and that folder hasn't pulled yet.
- **A template that you changed on the branch** shows once, as the branch has it. One that changed only in the
  repository since shows as it is there now.
- **The Library** doesn't list the branch's own. It has them once the repository's folder does.

## Start a session from a template

Once you have used a template, the three you used last stand under New session's message box.

1. Pick one. It goes on the message box as a chip, and × takes it off.
2. Write what this case is about, such as "For week 52". You can also send the template alone.
3. Press Send.

![New session with the template Late orders by week on the message box, and three templates under it](images/template-new-session.png#gh-dark-mode-only)
![New session with the template Late orders by week on the message box, and three templates under it](images/template-new-session-latte.png#gh-light-mode-only)

A cloud session and a plan can't start from a template.

## Find one in the Library

**Library** in the sidebar (⇧⌘Y) has every template you kept, under its shelf: each project's, and **Yours**.

- **Pick a shelf** in the row at the top, or step through them with ⇥.
- **List or Pictures** (V) shows a line for each template, or a small picture of what each draws.
- **Search** (/) reads the names and what each template is for. Esc empties it.

![The Library as a list, with the picked template whole in the panel at the right](images/library.png#gh-dark-mode-only)
![The Library as a list, with the picked template whole in the panel at the right](images/library-latte.png#gh-light-mode-only)

The panel at the right shows the picked template whole. L goes from the list into it, and H back.

- **Use in a new session** (↵) goes to New session with the template on the message box.
- **Use in**, with the name of the session you were in last (⌘↵), asks that session for the template's surface.

![The Library as pictures, each template drawn with its example data](images/library-pictures.png#gh-dark-mode-only)
![The Library as pictures, each template drawn with its example data](images/library-pictures-latte.png#gh-light-mode-only)

A template whose file has a mistake stays listed with a warning. The panel says what is wrong and on which line, and no
surface can start from it until it is mended, which **Edit** does. A drawing with code doesn't run while you look through the Library.

## Change a template

1. Pick it in the Library and press **Edit** (E). On the stage's Templates tab it is under **More**, and in a card's
   right-click menu.
2. Change its source at the left, or say under it what Claude should change. The picture at the right follows.
3. Press **Save** (⌘S). It takes the template's place, and what that held goes to the system's trash.

![Edit template: the source of Late orders by week at the left, and its picture at the right](images/template-edit.png#gh-dark-mode-only)
![Edit template: the source of Late orders by week at the left, and its picture at the right](images/template-edit-latte.png#gh-light-mode-only)

- **A mistake** stands under its line. Save waits until it is right, and **Fix line 7** asks Claude to mend it.
- **The name and when to use it** are the lines `# template:` and `# when:` that the source begins with.
- **Finish later** (Esc) keeps the change as a draft. Until you save it the template stays as it was, and its panel says
  that a change waits, with **Discard** and **Save it**.
- **When the file changed outside MoonVane meanwhile**, such as by a pull, nothing is written over. Both versions show
  side by side as pictures, with **Keep mine**, **Keep theirs** and **Keep both**.
- **A template that uses the project's macros** no longer does once Claude has drawn it and you save, in whatever folder
  Claude works: what the macros drew is written out in it. To keep them, change the source yourself.

A template that only a worktree's branch has can't be changed here until the repository's folder has it.

## Rename, copy, move or delete one

Pick it in the Library, then use the panel's buttons or right-click it:

- **Rename** (F2, or the right-click menu) changes its name and its file's.
- **Duplicate** makes a copy on the same shelf.
- **Move to** puts it on another shelf: from a project to yours, or from yours to a project that
  MoonVane reads the templates of.
- **Delete** (⌘⌫) moves its file to the system's trash. To have it again, put the file back from there.
- **Claude is told of it in new sessions** is a switch. It counts while
  [Settings](change-settings.md#choose-what-claude-knows-of-your-templates) has **Those switched on**, as it does from
  the start. Turned off, the template is there for you alone.

## Look up a project's macros and tokens

A project's templates, macros and tokens together are its surface kit, in `.moonvane/surfaces/`. A macro is a piece of a
surface that Claude can use by its name, and a token is a value with a name, such as a colour. While a kit has any, the
Library has the tabs **Macros** and **Tokens**. They list what there is, and a picked macro shows what it takes and what
it draws.

You change both as text, in the kit's `macros.kdl` and `tokens.kdl`. [DSL surfaces](../reference/dsl-surfaces.md#macros)
says how a macro is written.

## Choose what Claude is told

Settings › Surfaces says which templates a new session hears of and how many, whether Claude offers to save a surface
it draws again, and whether templates stand under New session's message box.
[Change settings](change-settings.md#choose-what-claude-knows-of-your-templates) goes through them.

## When a project's templates don't show

MoonVane reads a project's templates only in a folder whose settings you trusted for good. Anywhere else the Templates
tab and the Library say that they aren't read, and Settings names the project as not counted. Your own templates need
no trust: they are your files.

To have a project's read:

1. Start a session in the project's own folder. It asks whether to load the folder's settings, and
   `.moonvane/surfaces` is among the files it names.
2. Tick **Remember for this folder**, and press **Trust and load** (⌘↵).

What to expect of that trust:

- **The first template you save keeps it.** In a project's own folder that you had MoonVane remember, the template shows
  at once ([decision 2933](../decisions/2933-trust-holds-over-the-first-template-moonvane-saves.md)).
- **The first template in a worktree asks.** When the repository has none yet, the one you save in a worktree MoonVane
  made shows once you trusted the worktree's settings for good: reopen the session, and it asks.
- **A folder that never asked has no trust to keep.** With no `CLAUDE.md`, hooks or other settings of its own, its
  first template is what makes the next session ask.
- **A first template that git brings asks.** When a pull or a merge brings it, your own from a worktree too, the next
  session asks again, and the template shows once you had MoonVane remember that. One more template beside those you
  trusted asks nothing.

[Trusting a folder](start-a-session.md#trusting-a-folder) says what else the card covers.
