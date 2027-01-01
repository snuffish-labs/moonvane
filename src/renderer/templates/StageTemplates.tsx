// The stage's Templates tab (plan LB6, board LB-stage): the templates this session can start from, as cards with a
// picture, and a filter. Using one says it in this session.

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { Shelves, Template, TemplateRef, WorktreeShelf } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { sendTemplate } from "../parts/use-template.js";
import { folderName } from "../window/sessions.js";
import { othersGet, type Shelved, shelvesFor, useShelves, worktreeName } from "./shelves.js";
import { TemplatePicture } from "./TemplatePicture.js";
import "./templates.css";

const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const keyOf = ({ at }: Shelved) => `${at.shelf}/${at.file}`;

function mistakeText({ message, line, col }: NonNullable<Template["problem"]>): string {
  if (line === null) return message;
  return `Line ${line}${col === null ? "" : `, column ${col}`}: ${message}`;
}

function fixMessage({ file, name, problem }: Template): string {
  const where =
    problem && problem.line !== null
      ? ` on line ${problem.line}${problem.col !== null ? `, column ${problem.col}` : ""}`
      : "";
  const why = problem ? `${where}: ${problem.message}` : "";
  return `Fix the surface template “${name}” in \`.moonvane/surfaces/${file}\`. It has a mistake${why}. Read the file, put the mistake right, and save it.`;
}

function Card(props: {
  shelved: Shelved;
  read: TemplatesBridge["read"];
  pointed: boolean;
  actions: MenuAction[];
  onPoint: () => void;
}) {
  const { shelved, read, pointed, actions, onPoint } = props;
  const { name, when, changed, problem } = shelved.template;
  const [here, ...more] = actions;
  return (
    <ContextMenu
      top={{ kind: "none", label: name }}
      groups={[actions]}
      className="kd-template-card"
      role="group"
      aria-label={name}
      tabIndex={pointed ? 0 : -1}
      data-pointed={pointed || undefined}
      data-card={keyOf(shelved)}
      onFocus={onPoint}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.target !== e.currentTarget || here?.disabled) return;
        e.preventDefault();
        here?.onSelect();
      }}
    >
      {problem ? (
        <div className="kd-template-picture kd-template-picture-mistake" aria-hidden="true">
          <strong>Has a mistake</strong>
          {problem.line !== null && (
            <span>
              line {problem.line}
              {problem.col !== null ? `, col ${problem.col}` : ""}
            </span>
          )}
        </div>
      ) : (
        <TemplatePicture read={read} at={shelved.at} changed={changed} macros={shelved.macros} size="card" />
      )}
      <strong>{name}</strong>
      {problem ? (
        <span className="kd-template-when kd-template-mistake">{mistakeText(problem)}</span>
      ) : (
        when && <span className="kd-template-when">{when}</span>
      )}
      {(pointed || problem !== null) && here && (
        <span className="kd-template-card-actions">
          <Button
            variant={problem ? "secondary" : "primary"}
            {...(pointed && here.keys ? { kbd: here.keys } : {})}
            disabled={here.disabled}
            onClick={here.onSelect}
          >
            {here.label}
          </Button>
          {more.length > 0 && (
            <Menu>
              <MenuTrigger className="kd-button" data-variant="quiet" aria-label={`More for ${name}`}>
                More
              </MenuTrigger>
              <MenuContent className="kd-ctx" aria-label={`More for ${name}`} align="start" sideOffset={4}>
                {more.map((action) => (
                  <MenuItem
                    key={action.label}
                    className="kd-ctx-item"
                    value={action.label}
                    disabled={action.disabled ?? false}
                    onSelect={action.onSelect}
                  >
                    <span className="kd-ctx-label">{action.label}</span>
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          )}
        </span>
      )}
    </ContextMenu>
  );
}

/** The names of the folders whose templates aren't read, of those a session shows: its worktree's, and its project's. */
function unreadIn(shelves: Shelves | null, worktree: WorktreeShelf | null, folder: string): string[] {
  const project = shelves?.projects.find((p) => p.folder === folder);
  return [
    ...(worktree?.trusted === false ? [worktree.branch === null ? "this worktree" : worktreeName(worktree)] : []),
    ...(project?.trusted === false ? [folderName(folder)] : []),
  ];
}

/** Whether the Library has anything to show: a template, a draft, a macro, a token, or why a shelf isn't read. */
const libraryHasAny = ({ own, ownProblem, projects, hasDrafts }: Shelves) =>
  hasDrafts === true ||
  own.length > 0 ||
  ownProblem !== null ||
  projects.some((p) => !p.trusted || [p.templates, p.macros, p.tokens, p.problems].some((kept) => kept.length > 0));

export function StageTemplates(props: {
  templates: Pick<TemplatesBridge, "list" | "read" | "used" | "onChange">;
  /** The session's folder, whose project's templates are listed with your own. */
  cwd: string;
  /** Says a message in this session; left out while it takes none. */
  send: ((message: string) => void) | undefined;
  /** Starts a session in the same folder with this first message. */
  startNew: ((message: string) => Promise<void>) | undefined;
  /** Opens the template at `at` to change it, in the Library. */
  onEdit: ((at: TemplateRef) => Promise<void>) | undefined;
  /** Shows the Library, where every template is and can be changed. */
  onLibrary: (() => void) | undefined;
  /** One was used here, so what Claude opens from it is what to look at. */
  onUsed: () => void;
  /** Pre-fills the filter when opened from `/templates <word>`. */
  filterRequest?: { text: string; seq: number } | undefined;
}) {
  const { templates, cwd, send, startNew, onEdit, onLibrary, onUsed, filterRequest } = props;
  const chips = useKeys();
  const { shelves, error } = useShelves(templates, cwd);
  const [filter, setFilter] = useState(filterRequest?.text ?? "");
  const [pointed, setPointed] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const filterBox = useRef<HTMLInputElement>(null);
  const lastSeq = useRef(filterRequest?.seq ?? 0);
  useEffect(() => {
    if (!filterRequest) return;
    if (filterRequest.seq !== lastSeq.current) {
      lastSeq.current = filterRequest.seq;
      setFilter(filterRequest.text);
    }
    filterBox.current?.focus();
  }, [filterRequest]);
  const { worktree, branch, broken, folder, project, own } = shelvesFor(shelves, cwd);
  const matches = ({ template }: Shelved) =>
    plain(`${template.name} ${template.when ?? ""} ${template.problem?.message ?? ""}`).includes(plain(filter));
  const branchAll = [...branch, ...broken];
  const groups = [
    {
      title: `Only ${worktree?.branch ? `on ${worktree.branch}` : "in this worktree"}`,
      says: worktree && othersGet(worktree, branchAll.length),
      cards: branchAll.filter(matches),
    },
    { title: folderName(folder ?? cwd), says: null, cards: project.filter(matches) },
    { title: "Yours, in every project", says: null, cards: own.filter(matches) },
  ].filter((group) => group.cards.length > 0);
  const cards = groups.flatMap((group) => group.cards);
  const at = cards.find((card) => keyOf(card) === pointed) ?? cards[0];
  // The Library has no worktree's shelf, so there it can lack all that is here.
  const inLibrary = shelves === null || worktree === null || libraryHasAny(shelves);

  const use = (shelved: Shelved, to: (message: string) => void | Promise<void>, here: boolean) => {
    setFailed(null);
    const picked = { ...shelved.at, name: shelved.template.name };
    sendTemplate(templates, picked, { cwd, wrote: "", send: to }).then(
      () => here && onUsed(),
      (err: unknown) => setFailed(`Couldn't use ${picked.name}: ${errorText(err)}`),
    );
  };
  const fix = (shelved: Shelved) => {
    if (!send) return;
    setFailed(null);
    try {
      send(fixMessage(shelved.template));
    } catch (err: unknown) {
      setFailed(`Couldn't ask Claude to fix ${shelved.template.name}: ${errorText(err)}`);
    }
  };
  const edit = ({ at, template }: Shelved) => {
    setFailed(null);
    // What a worktree has as its repository does is the repository's to change.
    const from = at.shelf === "project" && folder !== null ? { ...at, folder } : at;
    onEdit?.(from).catch((err: unknown) => setFailed(`Couldn't open ${template.name} to change it: ${errorText(err)}`));
  };
  const actionsOf = (shelved: Shelved): MenuAction[] => {
    if (shelved.template.problem !== null) {
      return [{ label: "Ask Claude to fix it", keys: "↵", disabled: !send, onSelect: () => fix(shelved) }];
    }
    return [
      { label: "Use here", keys: "↵", disabled: !send, onSelect: () => send && use(shelved, send, true) },
      ...(startNew ? [{ label: "Use in a new session", onSelect: () => use(shelved, startNew, false) }] : []),
      // One that only the branch has can be changed once its repository has it (decision 2932).
      ...(onEdit && !branch.includes(shelved) ? [{ label: "Edit", onSelect: () => edit(shelved) }] : []),
    ];
  };
  /** The arrows move through the cards, in the order they are read. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const from = e.target;
    if (step === undefined || !(from instanceof HTMLElement) || !from.matches(".kd-template-card")) return;
    const next = cards[cards.findIndex((card) => keyOf(card) === from.dataset.card) + step];
    if (!next) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>(`[data-card="${CSS.escape(keyOf(next))}"]`)?.focus();
  };

  return (
    <div className="kd-templates" role="tabpanel" aria-label="Templates">
      <div className="kd-templates-head">
        <h2>Templates</h2>
        <input
          ref={filterBox}
          className="kd-templates-filter"
          type="search"
          placeholder="Filter"
          aria-label="Filter templates"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {onLibrary && inLibrary && (
          <Button variant="secondary" kbd={chips("window.library")} onClick={onLibrary}>
            Whole Library
          </Button>
        )}
      </div>
      {(error ?? failed) && (
        <p className="kd-templates-note kd-sheet-error" role="alert">
          {error ?? failed}
        </p>
      )}
      {!send && <p className="kd-templates-note">This session takes no message now, so nothing can be used here.</p>}
      {unreadIn(shelves, worktree, folder ?? cwd).map((name) => (
        <p key={name} className="kd-templates-note">
          The templates of {name} aren't read: MoonVane reads a project's only once you trust its project settings for
          good.
        </p>
      ))}
      {shelves && cards.length === 0 && (
        <p className="kd-templates-note">
          {filter.trim() === ""
            ? "No templates yet. Save as template, under a surface, keeps one."
            : `No template matches “${filter.trim()}”.`}
        </p>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows move between its cards, which take the focus. */}
      <div className="kd-templates-shelves" onKeyDown={onKeyDown}>
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="kd-templates-caps">{group.title}</h3>
            {group.says && <p className="kd-templates-note">{group.says}</p>}
            <div className="kd-templates-grid">
              {group.cards.map((card) => (
                <Card
                  key={keyOf(card)}
                  shelved={card}
                  read={templates.read}
                  pointed={card === at}
                  actions={actionsOf(card)}
                  onPoint={() => setPointed(keyOf(card))}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
