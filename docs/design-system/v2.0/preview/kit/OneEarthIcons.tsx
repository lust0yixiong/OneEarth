import { forwardRef, type ForwardRefExoticComponent, type RefAttributes, type SVGProps } from "react";
import icons from "./icons.json";

export type OeIconName = keyof typeof icons;

/**
 * Omit HTML `name` so SVGProps' optional `name?: string` can never overwrite `OeIcon`'s `name: OeIconName` (fixes TS2322).
 * Accepts `size`, `strokeWidth`, and `absoluteStrokeWidth` for drop-in compatibility with Lucide / KitIcons consumers.
 */
export interface OeIconProps extends Omit<SVGProps<SVGSVGElement>, "children" | "name"> {
  size?: number | string;
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
}

export type OeIconComponent = ForwardRefExoticComponent<OeIconProps & RefAttributes<SVGSVGElement>>;
/** Drop-in type alias so existing `icon: LucideIcon` component props compile without importing `lucide-react`. */
export type LucideIcon = OeIconComponent;

export const OeIcon = forwardRef<SVGSVGElement, OeIconProps & { name: OeIconName }>(function OeIcon(
  {
    name,
    size = 17,
    strokeWidth = 1.7,
    absoluteStrokeWidth: _absoluteStrokeWidth,
    className,
    "aria-label": ariaLabel,
    ...rest
  },
  ref,
) {
  const entry = icons[name];
  const resolvedStroke =
    _absoluteStrokeWidth && Number(size) > 0
      ? (Number(strokeWidth) * 24) / Number(size)
      : strokeWidth;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={resolvedStroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-oe-icon={name}
      className={className ? `oe-icon ${className}` : "oe-icon"}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      {...rest}
    >
      <path d={entry.path} />
    </svg>
  );
});

function make(name: OeIconName): OeIconComponent {
  const Icon = forwardRef<SVGSVGElement, OeIconProps>((props, ref) => (
    <OeIcon ref={ref} name={name} {...props} />
  ));
  Icon.displayName = `OneEarth-${name}`;
  return Icon;
}

/* ============================================================================
   1. V1.6 Original 34 Icons (100% preserved paths + workbench aliases)
   ============================================================================ */
export const History = make("history");
export const ArrowLeft = make("home");
export const Globe = make("map");
export const Earth = Globe;
export const ChartNoAxesColumn = make("compare");
export const ChartNoAxesCombined = ChartNoAxesColumn;
export const CalendarDays = make("time");
export const CalendarRange = CalendarDays;
export const Focus = make("center");
export const LocateFixed = Focus;
export const Layers = make("data");
export const Overview = make("overview");
export const Palette = make("color");
export const TypeIcon = make("type");
export const Layout = make("layout");
export const Shapes = make("icons");
export const Pointer = make("pointer");
export const MotionPlay = make("motion");
export const Code = make("code");
export const Code2 = Code;
export const Search = make("search");
export const ArrowUp = make("send");
export const X = make("close");
export const Plus = make("plus");
export const Minus = make("minus");
export const Copy = make("copy");
export const Download = make("download");
export const ExternalLink = make("export");
export const Check = make("check");
export const CircleAlert = make("warning");
export const AlertTriangle = CircleAlert;
export const Info = make("info");
export const MapPin = make("pin");
export const BookOpen = make("paper");
export const FileText = BookOpen;
export const Hexagon = make("grid");
export const RefreshCw = make("replay");
export const RotateCcw = RefreshCw;
export const ChevronRight = make("next");
export const Pause = make("pause");
export const Menu = make("menu");
export const List = Menu;
export const SlidersHorizontal = make("filter");
export const ListFilter = SlidersHorizontal;

/* ============================================================================
   2. V1.7 Supplemented 54 Product Icons (Zero lucide-react dependency)
   ============================================================================ */
export const Stop = make("stop");
export const Paperclip = make("attach");
export const Quote = make("quote");
export const MessageSquarePlus = make("new-chat");
export const MessageCirclePlus = MessageSquarePlus;
export const MessageSquare = make("message");
export const MessageCircle = MessageSquare;
export const ListChecks = make("source-list");
export const Pencil = make("edit");
export const Trash2 = make("trash");

export const OpenCanvas = make("open-canvas");
export const ReturnToChat = make("return-to-chat");
export const Maximize2 = make("maximize");
export const Expand = Maximize2;
export const Minimize2 = make("minimize");
export const Pin = make("pin-result");
export const PinOff = make("unpin-result");
export const Columns2 = make("split-compare");
export const PanelRight = make("panel-right");
export const ChartLine = make("chart-line");
export const ChartSpline = ChartLine;
export const Table2 = make("table");

export const Play = make("play");
export const PlayTimeline = Play;
export const Clock3 = make("clock");
export const Database = make("database");
export const Rows3 = Database;
export const HardDrive = make("hard-drive");
export const BoxSelect = make("box-select");
export const MoreHorizontal = make("more");
export const GripHorizontal = make("grip");
export const LoaderCircle = make("loader");

export const ChevronLeft = make("chevron-left");
export const ChevronUp = make("chevron-up");
export const ChevronDown = make("chevron-down");
export const ArrowUpRight = make("arrow-up-right");
export const ArrowLeftRight = make("arrow-left-right");
export const ArrowDown = make("arrow-down");
export const ArrowRight = make("arrow-right");

export const CircleCheck = make("circle-check");
export const CircleMinus = make("circle-minus");
export const Files = make("files");
export const FileSearch = make("file-search");
export const ListTree = make("list-tree");
export const Link2 = make("link");

export const Eye = make("eye");
export const Flame = make("flame");
export const Mountain = make("mountain");
export const Grid3X3 = make("grid-3x3");
export const Radio = make("radio");
export const Wind = make("wind");
export const Sun = make("sun");
export const Moon = make("moon");
export const Volume2 = make("volume");
export const VolumeX = make("volume-off");

export const Settings = make("settings");
export const User = make("user");
export const CircleUserRound = User;
export const Bookmark = make("bookmark");
export const LogOut = make("logout");
export const ShieldCheck = make("shield-check");
