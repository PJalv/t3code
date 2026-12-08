/**
 * Element picking inside a page a guest link shares. The page runs sandboxed in the guest's
 * browser, so the parent window talks to it with `postMessage` only.
 */
const PICK_MODE_METHOD = "t3/guest-page/pick-mode";
const PICKED_METHOD = "t3/guest-page/picked";

const PICK_TEXT_MAX_CHARS = 200;
const PICK_HTML_MAX_CHARS = 500;
const PICK_SELECTOR_MAX_CHARS = 300;

export interface GuestPagePick {
  /** The URL path of the page the element is on, which may be another shared page. */
  readonly path: string;
  readonly tagName: string;
  readonly selector: string;
  readonly text: string;
  readonly html: string;
}

/** Appended to every shared page. It does nothing until the parent turns pick mode on. */
export const GUEST_PAGE_PICK_SCRIPT = `<script>(function(){var p=window.parent;if(p===window)return;var on=false,box=null,cur=null;
function esc(v){return window.CSS&&CSS.escape?CSS.escape(v):v.replace(/[^\\w-]/g,"\\\\$&");}
function sel(el){var parts=[];while(el&&el.nodeType===1&&el!==document.documentElement&&parts.length<6){var s=el.tagName.toLowerCase();if(el.id){parts.unshift(s+"#"+esc(el.id));break;}var c=Array.prototype.slice.call(el.classList,0,2);if(c.length)s+="."+c.map(esc).join(".");var up=el.parentElement;if(up){var same=Array.prototype.filter.call(up.children,function(x){return x.tagName===el.tagName;});if(same.length>1)s+=":nth-of-type("+(same.indexOf(el)+1)+")";}parts.unshift(s);el=up;}return parts.join(" > ");}
function show(el){if(!box){box=document.createElement("div");box.style.cssText="position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #3b82f6;background:rgba(59,130,246,.12);border-radius:2px;box-sizing:border-box";}if(!box.isConnected)document.documentElement.appendChild(box);var r=el.getBoundingClientRect();box.style.left=r.left+"px";box.style.top=r.top+"px";box.style.width=r.width+"px";box.style.height=r.height+"px";}
function stop(){on=false;cur=null;if(box)box.remove();}
function target(e){var el=e.target;return el instanceof Element&&el!==box?el:null;}
addEventListener("mousemove",function(e){if(!on)return;var el=target(e);if(el){cur=el;show(el);}},true);
["pointerdown","mousedown","mouseup","pointerup","submit"].forEach(function(t){addEventListener(t,function(e){if(on){e.preventDefault();e.stopImmediatePropagation();}},{capture:true,passive:false});});
addEventListener("click",function(e){if(!on)return;e.preventDefault();e.stopImmediatePropagation();var el=target(e)||cur;if(!el)return;stop();p.postMessage({jsonrpc:"2.0",method:${JSON.stringify(PICKED_METHOD)},params:{path:location.pathname,tagName:el.tagName.toLowerCase(),selector:sel(el),text:(el.innerText||el.textContent||"").trim().slice(0,${PICK_TEXT_MAX_CHARS}),html:el.outerHTML.slice(0,${PICK_HTML_MAX_CHARS})}},"*");},true);
addEventListener("keydown",function(e){if(on&&e.key==="Escape"){stop();p.postMessage({jsonrpc:"2.0",method:${JSON.stringify(PICKED_METHOD)},params:null},"*");}},true);
addEventListener("message",function(e){var d=e.data;if(e.source!==p||!d||d.jsonrpc!=="2.0"||d.method!==${JSON.stringify(PICK_MODE_METHOD)}||!d.params)return;if(d.params.enabled===true)on=true;else stop();});})();</script>`;

export const guestPagePickModeMessage = (enabled: boolean) =>
  ({ jsonrpc: "2.0", method: PICK_MODE_METHOD, params: { enabled } }) as const;

const pickField = (source: Record<string, unknown>, key: string, max: number): string | null => {
  const value = source[key];
  return typeof value === "string" ? value.slice(0, max) : null;
};

/**
 * A pick the page posted: the element, `null` when the guest pressed Escape, or `undefined` for
 * any other message. The page is untrusted, so every field is checked and bounded.
 */
export function readGuestPagePick(data: unknown): GuestPagePick | null | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { jsonrpc, method, params } = data as Record<string, unknown>;
  if (jsonrpc !== "2.0" || method !== PICKED_METHOD) return undefined;
  if (params === null) return null;
  if (typeof params !== "object") return undefined;
  const fields = params as Record<string, unknown>;
  const path = pickField(fields, "path", 2_000);
  const tagName = pickField(fields, "tagName", 40);
  const selector = pickField(fields, "selector", PICK_SELECTOR_MAX_CHARS);
  const text = pickField(fields, "text", PICK_TEXT_MAX_CHARS);
  const html = pickField(fields, "html", PICK_HTML_MAX_CHARS);
  if (path === null || tagName === null || selector === null || text === null || html === null) {
    return undefined;
  }
  return { path, tagName, selector, text, html };
}

const fence = (body: string) => {
  const longest = Math.max(2, ...Array.from(body.matchAll(/`+/g), (match) => match[0].length));
  return "`".repeat(longest + 1);
};

/** The pick as the guest's message carries it to the agent. */
export function guestPagePickText(page: string, pick: GuestPagePick): string {
  const htmlFence = fence(pick.html);
  return [
    `Picked element on ${page}:`,
    `Selector: ${pick.selector || pick.tagName}`,
    `${htmlFence}html`,
    pick.html,
    htmlFence,
  ].join("\n");
}
