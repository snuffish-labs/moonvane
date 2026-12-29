/** A role token's colour as the page shows it now (tokens are light-dark() pairs, which a canvas can't read). */
export function role(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}
