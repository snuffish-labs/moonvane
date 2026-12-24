/** The gallery's drawing: how an order travels through Crate Yard, a made-up warehouse, as Claude drew it for the stage. */
export const CRATE_YARD = `
<svg viewBox="0 0 520 640" font-family="sans">
  <defs>
    <marker id="tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1 L9 5 L1 9 Z" fill="fg-3"/></marker>
    <g id="slip">
      <path d="M-14 -18 H7 L14 -11 V18 H-14 Z" fill="surface-high" stroke="accent" stroke-width="2" stroke-linejoin="round"/>
      <path d="M7 -18 V-11 H14 M-8 -5 H8 M-8 2 H8 M-8 9 H3" fill="none" stroke="accent" stroke-width="2"/>
    </g>
    <g id="crate">
      <rect x="-10" y="-8" width="20" height="16" rx="2" fill="pick-surface" stroke="accent" stroke-width="2"/>
      <path d="M-10 -2 H10 M-10 3 H10" stroke="accent" stroke-width="1.5"/>
    </g>
    <g id="ticket">
      <rect x="-17" y="-20" width="34" height="40" rx="4" fill="surface-high" stroke="accent" stroke-width="2"/>
      <use href="#crate" x="0" y="-5"/>
      <path d="M-10 12 H10" stroke="accent" stroke-width="2"/>
    </g>
  </defs>
  <g fill="none" stroke="fg-3" stroke-width="2" stroke-dasharray="5 5">
    <path d="M152 90 C200 60 262 60 312 90" marker-end="url(#tip)"/>
    <path d="M314 120 C240 130 215 230 170 268" marker-end="url(#tip)"/>
    <path d="M380 204 C380 228 321 224 321 266" marker-end="url(#tip)"/>
    <path d="M474 318 C516 350 516 452 424 462" marker-end="url(#tip)"/>
    <path d="M322 500 C280 470 220 470 174 505" marker-end="url(#tip)"/>
  </g>
  <rect x="75" y="28" width="70" height="122" rx="12" fill="surface-high" stroke="fg-3" stroke-width="2"/>
  <rect x="82" y="42" width="56" height="94" rx="4" fill="surface-sunken"/>
  <path d="M102 35 H118 M100 143 H120" stroke="fg-3" stroke-width="2" stroke-linecap="round"/>
  <use href="#crate" x="110" y="62"/>
  <path d="M91 82 H129 M91 91 H118" stroke="line-control" stroke-width="3" stroke-linecap="round"/>
  <rect x="87" y="106" width="46" height="22" rx="6" fill="accent"/>
  <text x="110" y="121" font-size="12" text-anchor="middle" fill="on-primary">Order</text>
  <use href="#slip" x="232" y="67"/>
  <text x="232" y="103" font-size="12" text-anchor="middle" fill="fg-2">order</text>
  <g fill="surface-high" stroke="fg-3" stroke-width="2">
    <path d="M335 138 V148 M425 138 V148" stroke-linecap="round"/>
    <rect x="322" y="38" width="116" height="102" rx="10"/>
    <rect x="331" y="47" width="98" height="24" rx="4" fill="surface-sunken"/>
    <rect x="331" y="77" width="98" height="24" rx="4" fill="surface-sunken"/>
    <rect x="331" y="107" width="98" height="24" rx="4" fill="surface-sunken"/>
  </g>
  <g fill="accent"><circle cx="343" cy="59" r="4"/><circle cx="343" cy="89" r="4"/><circle cx="343" cy="119" r="4"/></g>
  <path d="M388 59 H419 M388 89 H419 M388 119 H419" stroke="line-control" stroke-width="4" stroke-dasharray="4 4"/>
  <use href="#slip" x="231" y="183"/>
  <path d="M58 262 V342 A52 14 0 0 0 162 342 V262 Z" fill="surface-high" stroke="fg-3" stroke-width="2"/>
  <ellipse cx="110" cy="262" rx="52" ry="14" fill="surface-sunken" stroke="fg-3" stroke-width="2"/>
  <path d="M58 289 A52 14 0 0 0 162 289 M58 316 A52 14 0 0 0 162 316" fill="none" stroke="fg-3" stroke-width="2"/>
  <use href="#slip" x="110" y="318"/>
  <path d="M312 338 V356 M448 338 V356" stroke="fg-3" stroke-width="4" stroke-linecap="round"/>
  <rect x="290" y="318" width="180" height="22" rx="11" fill="surface-sunken" stroke="fg-3" stroke-width="2"/>
  <g fill="surface-high" stroke="fg-3" stroke-width="2">
    <circle cx="302" cy="329" r="6"/><circle cx="341" cy="329" r="6"/><circle cx="380" cy="329" r="6"/><circle cx="419" cy="329" r="6"/><circle cx="458" cy="329" r="6"/>
  </g>
  <use href="#ticket" x="321" y="296"/>
  <use href="#ticket" x="380" y="296"/>
  <use href="#ticket" x="439" y="296"/>
  <rect x="352" y="524" width="56" height="46" fill="surface-sunken" stroke="fg-3" stroke-width="2"/>
  <rect x="344" y="562" width="72" height="16" rx="5" fill="series-2"/>
  <rect x="345" y="438" width="70" height="108" rx="10" fill="surface-high" stroke="fg-3" stroke-width="2"/>
  <rect x="352" y="447" width="56" height="50" rx="4" fill="pick-surface" stroke="line-control"/>
  <use href="#crate" x="380" y="465"/>
  <path d="M371 484 L377 490 L389 479" fill="none" stroke="done" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <g fill="line-control">
    <circle cx="366" cy="508" r="4"/><circle cx="380" cy="508" r="4"/><circle cx="394" cy="508" r="4"/>
    <circle cx="366" cy="521" r="4"/><circle cx="380" cy="521" r="4"/><circle cx="394" cy="521" r="4"/>
  </g>
  <g fill="surface-sunken" stroke="fg-3" stroke-width="2">
    <rect x="405" y="484" width="20" height="14" rx="7"/><rect x="405" y="499" width="20" height="14" rx="7"/><rect x="405" y="514" width="20" height="14" rx="7"/><rect x="405" y="529" width="18" height="14" rx="7"/>
    <path d="M354 562 C330 546 328 516 338 501 C345 493 355 499 351 509 C347 523 352 531 363 540"/>
  </g>
  <use href="#ticket" x="248" y="478"/>
  <text x="248" y="517" font-size="12" text-anchor="middle" fill="fg-2">job</text>
  <path d="M68 550 V558 M152 550 V558" stroke="fg-3" stroke-width="6" stroke-linecap="round"/>
  <rect x="55" y="482" width="110" height="70" rx="12" fill="surface-high" stroke="fg-3" stroke-width="2"/>
  <rect x="72" y="490" width="76" height="8" rx="4" fill="fg-3"/>
  <rect x="80" y="432" width="60" height="62" rx="2" fill="surface" stroke="accent" stroke-width="2"/>
  <path d="M88 443 H122 M88 451 H112" stroke="accent" stroke-width="2"/>
  <path d="M90 460 V482 M98 460 V482 M110 460 V482 M122 460 V482 M130 460 V482" stroke="fg" stroke-width="2"/>
  <path d="M94 460 V482 M104 460 V482 M116 460 V482" stroke="fg" stroke-width="4"/>
  <path d="M70 514 H150" stroke="line-control" stroke-width="2"/>
  <circle cx="76" cy="533" r="5" fill="done"/>
  <rect x="116" y="527" width="32" height="12" rx="6" fill="surface-sunken" stroke="line-control"/>
  <g fill="accent"><circle cx="56" cy="167" r="10"/><circle cx="350" cy="167" r="10"/><circle cx="34" cy="381" r="10"/><circle cx="328" cy="381" r="10"/><circle cx="296" cy="595" r="10"/><circle cx="42" cy="595" r="10"/></g>
  <g font-size="12" text-anchor="middle" fill="on-primary">
    <text x="56" y="171">1</text><text x="350" y="171">2</text><text x="34" y="385">3</text><text x="328" y="385">3</text><text x="296" y="599">4</text><text x="42" y="599">5</text>
  </g>
  <g font-size="14" font-weight="600" text-anchor="middle" fill="fg">
    <text x="110" y="172">Phone app</text><text x="380" y="172">API</text><text x="110" y="386">Orders database</text><text x="380" y="386">Job queue</text><text x="380" y="600">Picker's handheld</text><text x="110" y="600">Label printer</text>
  </g>
  <g font-size="12" text-anchor="middle" fill="fg-2">
    <text x="110" y="190">sends the order</text><text x="380" y="190">saves it and queues a job</text><text x="110" y="404">keeps the order</text><text x="380" y="404">holds jobs for the pickers</text><text x="380" y="618">takes the next job</text><text x="110" y="618">prints the label</text>
  </g>
</svg>
`;

/** One that goes round for as long as it is there. */
export const BELT = `
<svg viewBox="0 0 520 170" font-size="13" text-anchor="middle">
  <defs>
    <clipPath id="room"><rect x="21" y="20" width="478" height="90"/></clipPath>
    <g id="box"><rect x="-22" y="66" width="44" height="34" rx="3" fill="series-2" stroke="fg-3" stroke-width="2"/><path d="M-22 78h44M-22 88h44" stroke="fg-3" stroke-width="2"/></g>
  </defs>
  <rect x="20" y="102" width="480" height="24" rx="12" fill="surface-sunken" stroke="fg-3" stroke-width="2"/>
  <g fill="surface-high" stroke="fg-3" stroke-width="2"><circle cx="36" cy="114" r="6"/><circle cx="148" cy="114" r="6"/><circle cx="260" cy="114" r="6"/><circle cx="372" cy="114" r="6"/><circle cx="484" cy="114" r="6"/></g>
  <g clip-path="url(#room)">
    <g transform="translate(60 0)">
      <animateTransform attributeName="transform" type="translate" values="0 0;120 0" dur="3s" repeatCount="indefinite"/>
      <use href="#box" x="-40"/><use href="#box" x="80"/><use href="#box" x="200"/><use href="#box" x="320"/><use href="#box" x="440"/>
    </g>
  </g>
  <path d="M222 100V34a8 8 0 0 1 8-8h60a8 8 0 0 1 8 8v66" fill="none" stroke="fg-3" stroke-width="3"/>
  <circle cx="260" cy="26" r="7" fill="done">
    <animate attributeName="opacity" values="0.3;1;1;0.3" keyTimes="0;0.4;0.6;1" dur="3s" repeatCount="indefinite"/>
  </circle>
  <text x="110" y="154" fill="fg-2">waiting</text>
  <text x="260" y="154" font-weight="600">scanner</text>
  <text x="410" y="154" fill="fg-2">on its way</text>
</svg>
`;

/** One that plays once. */
export const ROUTE = `
<svg viewBox="0 0 520 140" font-size="13" text-anchor="middle">
  <path d="M50 90C130 90 120 40 200 40S300 90 340 90S420 40 470 40" fill="none" stroke="accent" stroke-width="3" stroke-linecap="round" stroke-dasharray="500">
    <animate attributeName="stroke-dashoffset" values="500;0" dur="3s" fill="freeze"/>
  </path>
  <g>
    <animate attributeName="opacity" values="0;0;1" keyTimes="0;0.9;1" dur="0.1s" fill="freeze"/>
    <circle cx="50" cy="90" r="8" fill="surface-high" stroke="accent" stroke-width="2"/>
    <text x="50" y="118" fill="fg-2">dock</text>
  </g>
  <g>
    <animate attributeName="opacity" values="0;0;1" keyTimes="0;0.9;1" dur="1s" fill="freeze"/>
    <circle cx="200" cy="40" r="8" fill="surface-high" stroke="accent" stroke-width="2"/>
    <text x="200" y="68" fill="fg-2">shelf 12</text>
  </g>
  <g>
    <animate attributeName="opacity" values="0;0;1" keyTimes="0;0.9;1" dur="2s" fill="freeze"/>
    <circle cx="340" cy="90" r="8" fill="surface-high" stroke="accent" stroke-width="2"/>
    <text x="340" y="118" fill="fg-2">packing</text>
  </g>
  <g>
    <animate attributeName="opacity" values="0;0;1" keyTimes="0;0.9;1" dur="3s" fill="freeze"/>
    <circle cx="470" cy="40" r="8" fill="surface-high" stroke="accent" stroke-width="2"/>
    <text x="470" y="68" fill="fg-2">van</text>
  </g>
</svg>
`;
