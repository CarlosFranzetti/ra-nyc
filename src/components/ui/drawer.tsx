import { Drawer as DrawerPrimitive } from "vaul";
import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  type ComponentProps,
  type MouseEvent,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { cn } from "@/lib/utils";

/**
 * Desktop: the same sheets, rendered into a pane instead of over the page.
 *
 * On the phone every one of these is a vaul drawer. On desktop the detail pane
 * is a column of the page, and the event, the artist, the venue and the map
 * are *layers in that column*: the same components, with the same contents,
 * drawn by `DrawerContent` into the pane element instead of a portal over the
 * window. Nothing inside a sheet knows which it is in.
 *
 * `PaneTarget` is the element they are drawn into (HomePage provides it), and
 * `panel` on a `Drawer` opts that sheet in. Both are needed: without a pane
 * there is nowhere to draw, and Customize is deliberately not a panel — it is
 * already a side panel and does not stack over an event.
 */
interface PanelState {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}
const PanelContext = createContext<PanelState | null>(null);
const PaneTargetContext = createContext<HTMLElement | null>(null);
export const PaneTarget = PaneTargetContext.Provider;

/**
 * Thin wrapper over vaul.
 *
 * vaul is here rather than a hand-rolled sheet because drag-to-dismiss with
 * velocity is most of what makes a bottom sheet feel native, and that is not
 * worth reimplementing. This is the only headless-UI dependency in the project;
 * the rest of the original's shadcn tree was left behind.
 *
 * `layer` exists so sheets can stack: the artist sheet opens *over* an already
 * open event sheet, and both a portal's overlay and its content need to sit
 * above the one beneath.
 */
/**
 * The sheet root, with the iOS background-scale on by default.
 *
 * `shouldScaleBackground` is what drives the `vaul-drawer-wrapper` in App.tsx:
 * the page behind scales back, rounds its corners and dims while the sheet is
 * up. See the note there for why it matters.
 *
 * **On by default, off for stacked sheets.** The artist sheet opens *over* an
 * already-open event sheet, and these are two sibling Drawers rather than
 * vaul's `NestedRoot` — so if both asked for the effect, the second would scale
 * an already-scaled page and the listings would shrink twice. The second sheet
 * is not being presented over the page; it is being presented over the first
 * sheet, which does not move. Pass `scaleBackground={false}` there.
 */
export function Drawer({
  scaleBackground = true,
  panel = false,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Root> & {
  scaleBackground?: boolean;
  /** On desktop, draw into the detail pane instead of over the page. */
  panel?: boolean;
}) {
  const desktop = useIsDesktop();
  const target = useContext(PaneTargetContext);
  if (panel && desktop && target) {
    return (
      <PanelContext.Provider
        value={{ open: Boolean(props.open), onOpenChange: props.onOpenChange ?? (() => {}) }}
      >
        {props.children}
      </PanelContext.Provider>
    );
  }
  return <DrawerPrimitive.Root shouldScaleBackground={scaleBackground} {...props} />;
}

export const DrawerTrigger = DrawerPrimitive.Trigger;

/** vaul's Title needs a dialog around it; in the pane it is just a heading. */
export function DrawerTitle(props: ComponentProps<typeof DrawerPrimitive.Title>) {
  const panel = useContext(PanelContext);
  if (panel) {
    const { asChild: _asChild, ...rest } = props;
    return <h2 {...rest} />;
  }
  return <DrawerPrimitive.Title {...props} />;
}

export function DrawerClose({
  asChild,
  children,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Close>) {
  const panel = useContext(PanelContext);
  if (!panel) {
    return (
      <DrawerPrimitive.Close asChild={asChild} {...props}>
        {children}
      </DrawerPrimitive.Close>
    );
  }
  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{ onClick?: (e: MouseEvent<HTMLElement>) => void }>;
    return cloneElement(child, {
      onClick: (e: MouseEvent<HTMLElement>) => {
        child.props.onClick?.(e);
        panel.onOpenChange(false);
      },
    });
  }
  return (
    <button type="button" {...(props as object)} onClick={() => panel.onOpenChange(false)}>
      {children}
    </button>
  );
}

/**
 * The way back out of a layer in the pane. Renders nothing on the phone, where
 * a sheet is dismissed by dragging it or tapping outside it.
 */
export function PanelBack({ label = "Back" }: { label?: string }) {
  const panel = useContext(PanelContext);
  if (!panel) return null;
  return (
    <button
      type="button"
      onClick={() => panel.onOpenChange(false)}
      aria-label={`${label} (Esc)`}
      className="tap-row -ml-1 gap-1 rounded-md pl-1 pr-3 text-sm text-muted-foreground transition-smooth hover:text-foreground"
    >
      <ChevronLeft className="h-5 w-5" />
      {label}
    </button>
  );
}

const LAYERS = {
  base: { overlay: "z-50", content: "z-50" },
  over: { overlay: "z-[60]", content: "z-[60]" },
} as const;

export function DrawerContent({
  className,
  children,
  direction = "bottom",
  layer = "base",
  paneLevel = 1,
  ...props
}: ComponentProps<typeof DrawerPrimitive.Content> & {
  direction?: "bottom" | "right";
  layer?: keyof typeof LAYERS;
  /** Desktop only: where this layer sits in the pane. 0 is the map, higher covers lower. */
  paneLevel?: number;
}) {
  const z = LAYERS[layer];
  const panel = useContext(PanelContext);
  const target = useContext(PaneTargetContext);

  // In the pane: no overlay, no drag, no phone-sized max-height. `className` is
  // the sheet's own sizing for a bottom sheet and means nothing here; the layer
  // fills the pane and the contents lay themselves out inside it.
  if (panel) {
    if (!panel.open || !target) return null;
    return createPortal(
      <section data-desk-layer="" data-pane-level={paneLevel} style={{ zIndex: paneLevel }}>
        {children}
      </section>,
      target,
    );
  }

  return (
    <DrawerPrimitive.Portal>
      <DrawerPrimitive.Overlay className={cn("fixed inset-0 bg-black/70", z.overlay)} />
      <DrawerPrimitive.Content
        className={cn(
          "fixed flex flex-col bg-background border-border",
          z.content,
          // Promote to its own layer so dragging composites instead of
          // repainting, and never animate width/height during a drag.
          "will-change-transform",
          // `max(--player-h, --kb)` rather than just the player height: with
          // the keyboard up, the transport is behind it and unreachable, so
          // reserving room for it there would be reserving room twice. --kb is
          // 0 whenever there is no keyboard, which is every case but one.
          direction === "bottom"
            ? "inset-x-0 bottom-[max(var(--player-h),var(--kb,0px))] mx-auto max-h-[calc(90vh_-_var(--player-h))] max-w-md rounded-t-2xl border-t"
            : "inset-y-0 bottom-[max(var(--player-h),var(--kb,0px))] right-0 w-[360px] max-w-[92vw] border-l desk:w-[26rem]",
          className,
        )}
        {...props}
      >
        {direction === "bottom" && (
          // Grab handle. Without it the sheet reads as a stuck panel rather
          // than something you can flick away.
          <div className="mx-auto mt-2 mb-1 h-1 w-10 flex-shrink-0 rounded-full bg-muted-foreground/40" />
        )}
        {children}
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}
