# 0047. A project's surface macros expand before a surface is checked

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A project that shows the same kind of block again and again, such as a status card, had Claude write it out in
primitives each time. A template only helps with a whole surface. Issue
[#714](https://github.com/snuffish-labs/moonvane/issues/714) asks for blocks a project defines itself, without opening a
way to HTML or scripts ([0033](0033-agui-dsl-surfaces.md)).

## Decision

- **A macro is a `define` block of primitives**, in one file, `.moonvane/surfaces/macros.kdl`. One file makes it plain what
  is a macro and what is a template, and one error message covers it.
- **The session host expands calls** before the surface or patch is checked. The window, History and the reply format
  only ever see primitives, so none of them had to change, and every rule for primitives holds for macros too.
- **Params are written `$param.name`** and stand for whole values. Text inside strings isn't replaced: a condition or a
  code sample would then need quoting rules of its own.
- **Every param is required, and a call has no children.** Defaults and slots can come when a project needs them.
- **Ids come from the call**, so two calls never clash and a comment on one names it.
- **A macro that calls itself is an error, and calls stop at 2000 nodes and list items.** Macros that can't call themselves always end,
  so there is no separate limit on depth.

## Consequences

- Claude sees a macro's name and params, not its block. It can read the file when it needs more.
- Changing a macro doesn't change surfaces that are already open or in History.
- A patch can't change a call's params. It changes the bound `$data`, patches the primitives or replaces the node.
- The preview while Claude writes shows the call's name, since the window doesn't have the macros.
