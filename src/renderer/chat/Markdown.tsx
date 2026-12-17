import { Markdown } from "@tanstack/markdown/react";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { type AnchorHTMLAttributes, type HTMLAttributes, isValidElement, memo, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { COMMENT, FILE, parseFile, REPLY } from "./markdown-profiles.js";

/** Links open outside the app, never in place of it. */
function ExternalLink(props: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} target="_blank" rel="noreferrer noopener" />;
}

const MARKDOWN_LANGS = new Set(["md", "markdown", "mdx"]);

/** The fence's language, from the `language-<lang>` class the renderer puts on the inner <code>. */
function fenceLang(children: unknown): string | null {
  if (!isValidElement<{ className?: string }>(children)) return null;
  return /\blanguage-(\S+)/.exec(children.props.className ?? "")?.[1]?.toLowerCase() ?? null;
}

type CopyState = "idle" | "copied" | "failed";
const COPY_LABEL: Record<CopyState, string> = { idle: "Copy", copied: "Copied", failed: "Copy failed" };

/** Copies text, then says on the button for a moment whether it worked. */
function useCopy(): [string, (text: string) => void] {
  const [state, setState] = useState<CopyState>("idle");
  const show = (next: CopyState) => {
    setState(next);
    setTimeout(() => setState("idle"), 1500);
  };
  const copy = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => show("copied"),
      () => show("failed"),
    );
  };
  return [COPY_LABEL[state], copy];
}

/** A code block with Preview and Copy in its corner. */
export function CodeBlock(props: HTMLAttributes<HTMLPreElement>) {
  const ref = useRef<HTMLPreElement>(null);
  const [copyLabel, copy] = useCopy();
  // The text last previewed stays after close, so the dialog can finish closing and give focus back.
  const [preview, setPreview] = useState("");
  const [open, setOpen] = useState(false);
  const lang = fenceLang(props.children);
  const text = () => ref.current?.textContent ?? "";
  return (
    <div className="kd-code-block">
      <pre ref={ref} {...props} />
      <div className="kd-code-actions">
        <Button
          variant="secondary"
          onClick={() => {
            setPreview(text());
            setOpen(true);
          }}
        >
          Preview
        </Button>
        <Button variant="secondary" onClick={() => copy(text())}>
          {copyLabel}
        </Button>
      </div>
      <CodePreview text={preview} lang={lang} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

type Mode = "preview" | "code";

interface PreviewProps {
  text: string;
  lang: string | null;
  open: boolean;
  onClose: () => void;
}

/**
 * The block in a large dialog. Markdown (an `md` fence, or one with no language) switches between rendered Preview
 * and raw Code; other languages show Code only.
 */
export function CodePreview({ text, lang, open, onClose }: PreviewProps) {
  const renderable = lang === null || MARKDOWN_LANGS.has(lang);
  const [mode, setMode] = useState<Mode>(lang !== null && renderable ? "preview" : "code");
  const [copyLabel, copy] = useCopy();
  // Not gated on `open`: the dialog stays mounted while it closes, and its tabs list needs the Tabs root till then.
  const parsed = useMemo(() => (renderable ? parseFile(text) : null), [renderable, text]);
  const code = <pre className="kd-preview-src">{text}</pre>;
  const bar = (
    <div className="kd-preview-bar">
      <span className="kd-preview-lang">{lang ?? "text"}</span>
      {renderable && (
        <TabsList className="kd-tabs" aria-label="View">
          <TabsTab value="preview">Preview</TabsTab>
          <TabsTab value="code">Code</TabsTab>
        </TabsList>
      )}
      <Button variant="quiet" onClick={() => copy(text)}>
        {copyLabel}
      </Button>
      <Button variant="quiet" kbd="Esc" onClick={onClose}>
        Close
      </Button>
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-preview" aria-label="File preview">
        {parsed ? (
          <Tabs className="kd-preview-tabs" value={mode} onValueChange={(next) => next && setMode(next as Mode)}>
            {bar}
            <div className="kd-preview-body">
              <TabsPanel value="preview" className="kd-md">
                {parsed.frontmatter && <pre className="kd-preview-front">{parsed.frontmatter}</pre>}
                <Markdown {...FILE} components={{ a: ExternalLink }}>
                  {parsed}
                </Markdown>
              </TabsPanel>
              <TabsPanel value="code">{code}</TabsPanel>
            </div>
          </Tabs>
        ) : (
          <>
            {bar}
            <div className="kd-preview-body">{code}</div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const components = { a: ExternalLink, pre: CodeBlock };

/**
 * Claude's text in the chat as Markdown, which may still be streaming. Each render parses the whole text; nothing
 * is kept between updates.
 */
export const ReplyMarkdown = memo(function ReplyMarkdown({ source }: { source: string }) {
  return (
    <div className="kd-md">
      <Markdown {...REPLY} components={components}>
        {source}
      </Markdown>
    </div>
  );
});

/** A comment on a pull request, as Azure DevOps renders it: Markdown, its bots' folds and emoji, no images. */
export const CommentMarkdown = memo(function CommentMarkdown({ source }: { source: string }) {
  return (
    <div className="kd-md kd-comment-md">
      <Markdown {...COMMENT} components={components}>
        {source}
      </Markdown>
    </div>
  );
});
