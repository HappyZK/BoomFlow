import type { ComponentType, SVGProps } from "react"
import {
  AlertCircle as LucideAlertCircle,
  ArrowLeftRight as LucideArrowLeftRight,
  Bold as LucideBold,
  BookmarkIcon as LucideBookmarkIcon,
  CheckCircle2 as LucideCheckCircle2,
  CheckIcon as LucideCheckIcon,
  ChevronDownIcon as LucideChevronDownIcon,
  ChevronLeft as LucideChevronLeft,
  ChevronUpIcon as LucideChevronUpIcon,
  Circle as LucideCircle,
  CircleCheckIcon as LucideCircleCheckIcon,
  Download as LucideDownload,
  Eye as LucideEye,
  FileText as LucideFileText,
  FolderOpen as LucideFolderOpen,
  Image as LucideImage,
  InfoIcon as LucideInfoIcon,
  Italic as LucideItalic,
  Loader2Icon as LucideLoader2Icon,
  Minus as LucideMinus,
  Moon as LucideMoon,
  OctagonXIcon as LucideOctagonXIcon,
  Package as LucidePackage,
  Pin as LucidePin,
  PinOff as LucidePinOff,
  Plus as LucidePlus,
  RefreshCw as LucideRefreshCw,
  Save as LucideSave,
  SearchIcon as LucideSearchIcon,
  Settings as LucideSettings,
  Shapes as LucideShapes,
  Sun as LucideSun,
  Terminal as LucideTerminal,
  Trash2 as LucideTrash2,
  TriangleAlertIcon as LucideTriangleAlertIcon,
  Underline as LucideUnderline,
  Wifi as LucideWifi,
  X as LucideX,
  Zap as LucideZap,
} from "lucide-react"
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowsLeftRight,
  IconBold,
  IconBolt,
  IconBookmark,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronUp,
  IconCircle,
  IconCircleCheck,
  IconCircleX,
  IconDeviceFloppy,
  IconDownload,
  IconEye,
  IconFileText,
  IconFolderOpen,
  IconInfoCircle,
  IconItalic,
  IconLoader2,
  IconMinus,
  IconMoon,
  IconPackage,
  IconPhoto,
  IconPinned,
  IconPinnedOff,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShape,
  IconSun,
  IconTerminal,
  IconTrash,
  IconUnderline,
  IconWifi,
  IconX,
} from "@tabler/icons-react"
import {
  ArrowsClockwise as PhosphorArrowsClockwise,
  ArrowsLeftRight as PhosphorArrowsLeftRight,
  Bookmark as PhosphorBookmark,
  CaretDown as PhosphorCaretDown,
  CaretLeft as PhosphorCaretLeft,
  CaretUp as PhosphorCaretUp,
  Check as PhosphorCheck,
  CheckCircle as PhosphorCheckCircle,
  Circle as PhosphorCircle,
  Download as PhosphorDownload,
  Eye as PhosphorEye,
  FileText as PhosphorFileText,
  FloppyDisk as PhosphorFloppyDisk,
  FolderOpen as PhosphorFolderOpen,
  Gear as PhosphorGear,
  Image as PhosphorImage,
  Info as PhosphorInfo,
  Lightning as PhosphorLightning,
  MagnifyingGlass as PhosphorMagnifyingGlass,
  Minus as PhosphorMinus,
  Moon as PhosphorMoon,
  Package as PhosphorPackage,
  Plus as PhosphorPlus,
  PushPin as PhosphorPushPin,
  PushPinSlash as PhosphorPushPinSlash,
  Shapes as PhosphorShapes,
  Spinner as PhosphorSpinner,
  Sun as PhosphorSun,
  Terminal as PhosphorTerminal,
  TextB as PhosphorTextB,
  TextItalic as PhosphorTextItalic,
  TextUnderline as PhosphorTextUnderline,
  Trash as PhosphorTrash,
  WarningCircle as PhosphorWarningCircle,
  WifiHigh as PhosphorWifiHigh,
  X as PhosphorX,
  XCircle as PhosphorXCircle,
} from "@phosphor-icons/react"
import {
  RiAddLine,
  RiAlertLine,
  RiArchiveLine,
  RiArrowDownSLine,
  RiArrowLeftRightLine,
  RiArrowLeftSLine,
  RiArrowUpSLine,
  RiBookmarkLine,
  RiBold,
  RiCheckboxBlankCircleLine,
  RiCheckboxCircleLine,
  RiCheckLine,
  RiCloseCircleLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiDownloadLine,
  RiEyeLine,
  RiFileTextLine,
  RiFlashlightLine,
  RiFolderOpenLine,
  RiImageLine,
  RiInformationLine,
  RiItalic,
  RiLoader4Line,
  RiMoonLine,
  RiPushpinLine,
  RiRefreshLine,
  RiSaveLine,
  RiSearchLine,
  RiSettings3Line,
  RiShapesLine,
  RiSubtractLine,
  RiSunLine,
  RiTerminalBoxLine,
  RiUnderline,
  RiUnpinLine,
  RiWifiLine,
} from "@remixicon/react"
import {
  AlertCircleIcon as HugeAlertCircleIcon,
  ArrowDown01Icon as HugeArrowDown01Icon,
  ArrowLeft01Icon as HugeArrowLeft01Icon,
  ArrowLeftRightIcon as HugeArrowLeftRightIcon,
  ArrowUp01Icon as HugeArrowUp01Icon,
  Bookmark01Icon as HugeBookmark01Icon,
  Cancel01Icon as HugeCancel01Icon,
  CancelCircleIcon as HugeCancelCircleIcon,
  CheckmarkCircle01Icon as HugeCheckmarkCircle01Icon,
  CircleIcon as HugeCircleIcon,
  ComputerTerminal01Icon as HugeComputerTerminal01Icon,
  Delete02Icon as HugeDelete02Icon,
  Download01Icon as HugeDownload01Icon,
  File01Icon as HugeFile01Icon,
  FloppyDiskIcon as HugeFloppyDiskIcon,
  FolderOpenIcon as HugeFolderOpenIcon,
  Image01Icon as HugeImage01Icon,
  InformationCircleIcon as HugeInformationCircleIcon,
  Loading03Icon as HugeLoading03Icon,
  MinusSignIcon as HugeMinusSignIcon,
  Moon02Icon as HugeMoon02Icon,
  PackageIcon as HugePackageIcon,
  PinIcon as HugePinIcon,
  PinOffIcon as HugePinOffIcon,
  PlusSignIcon as HugePlusSignIcon,
  RefreshIcon as HugeRefreshIcon,
  Search01Icon as HugeSearch01Icon,
  Settings01Icon as HugeSettings01Icon,
  ShapesIcon as HugeShapesIcon,
  Sun01Icon as HugeSun01Icon,
  TextBoldIcon as HugeTextBoldIcon,
  TextItalicIcon as HugeTextItalicIcon,
  TextUnderlineIcon as HugeTextUnderlineIcon,
  Tick02Icon as HugeTick02Icon,
  ViewIcon as HugeViewIcon,
  Wifi01Icon as HugeWifi01Icon,
  ZapIcon as HugeZapIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"

import { type IconLibraryName, useStyle } from "@/components/style-provider"

export type AppIconProps = Omit<SVGProps<SVGSVGElement>, "name"> & {
  size?: string | number
  strokeWidth?: number
}

type GenericIconComponent = ComponentType<Record<string, unknown>>

const LUCIDE_ICON_MAP = {
  AlertCircle: LucideAlertCircle,
  ArrowLeftRight: LucideArrowLeftRight,
  Bold: LucideBold,
  BookmarkIcon: LucideBookmarkIcon,
  CheckCircle2: LucideCheckCircle2,
  CheckIcon: LucideCheckIcon,
  ChevronDownIcon: LucideChevronDownIcon,
  ChevronLeft: LucideChevronLeft,
  ChevronUpIcon: LucideChevronUpIcon,
  Circle: LucideCircle,
  CircleCheckIcon: LucideCircleCheckIcon,
  Download: LucideDownload,
  Eye: LucideEye,
  FileText: LucideFileText,
  FolderOpen: LucideFolderOpen,
  Image: LucideImage,
  InfoIcon: LucideInfoIcon,
  Italic: LucideItalic,
  Loader2Icon: LucideLoader2Icon,
  Minus: LucideMinus,
  Moon: LucideMoon,
  OctagonXIcon: LucideOctagonXIcon,
  Package: LucidePackage,
  Pin: LucidePin,
  PinOff: LucidePinOff,
  Plus: LucidePlus,
  RefreshCw: LucideRefreshCw,
  Save: LucideSave,
  SearchIcon: LucideSearchIcon,
  Settings: LucideSettings,
  Shapes: LucideShapes,
  Sun: LucideSun,
  Terminal: LucideTerminal,
  Trash2: LucideTrash2,
  TriangleAlertIcon: LucideTriangleAlertIcon,
  Underline: LucideUnderline,
  Wifi: LucideWifi,
  X: LucideX,
  Zap: LucideZap,
} as const

type AppIconName = keyof typeof LUCIDE_ICON_MAP

const TABLER_ICON_MAP: Record<AppIconName, GenericIconComponent> = {
  AlertCircle: IconAlertCircle,
  ArrowLeftRight: IconArrowsLeftRight,
  Bold: IconBold,
  BookmarkIcon: IconBookmark,
  CheckCircle2: IconCircleCheck,
  CheckIcon: IconCheck,
  ChevronDownIcon: IconChevronDown,
  ChevronLeft: IconChevronLeft,
  ChevronUpIcon: IconChevronUp,
  Circle: IconCircle,
  CircleCheckIcon: IconCircleCheck,
  Download: IconDownload,
  Eye: IconEye,
  FileText: IconFileText,
  FolderOpen: IconFolderOpen,
  Image: IconPhoto,
  InfoIcon: IconInfoCircle,
  Italic: IconItalic,
  Loader2Icon: IconLoader2,
  Minus: IconMinus,
  Moon: IconMoon,
  OctagonXIcon: IconCircleX,
  Package: IconPackage,
  Pin: IconPinned,
  PinOff: IconPinnedOff,
  Plus: IconPlus,
  RefreshCw: IconRefresh,
  Save: IconDeviceFloppy,
  SearchIcon: IconSearch,
  Settings: IconSettings,
  Shapes: IconShape,
  Sun: IconSun,
  Terminal: IconTerminal,
  Trash2: IconTrash,
  TriangleAlertIcon: IconAlertTriangle,
  Underline: IconUnderline,
  Wifi: IconWifi,
  X: IconX,
  Zap: IconBolt,
}

const PHOSPHOR_ICON_MAP: Record<AppIconName, GenericIconComponent> = {
  AlertCircle: PhosphorWarningCircle,
  ArrowLeftRight: PhosphorArrowsLeftRight,
  Bold: PhosphorTextB,
  BookmarkIcon: PhosphorBookmark,
  CheckCircle2: PhosphorCheckCircle,
  CheckIcon: PhosphorCheck,
  ChevronDownIcon: PhosphorCaretDown,
  ChevronLeft: PhosphorCaretLeft,
  ChevronUpIcon: PhosphorCaretUp,
  Circle: PhosphorCircle,
  CircleCheckIcon: PhosphorCheckCircle,
  Download: PhosphorDownload,
  Eye: PhosphorEye,
  FileText: PhosphorFileText,
  FolderOpen: PhosphorFolderOpen,
  Image: PhosphorImage,
  InfoIcon: PhosphorInfo,
  Italic: PhosphorTextItalic,
  Loader2Icon: PhosphorSpinner,
  Minus: PhosphorMinus,
  Moon: PhosphorMoon,
  OctagonXIcon: PhosphorXCircle,
  Package: PhosphorPackage,
  Pin: PhosphorPushPin,
  PinOff: PhosphorPushPinSlash,
  Plus: PhosphorPlus,
  RefreshCw: PhosphorArrowsClockwise,
  Save: PhosphorFloppyDisk,
  SearchIcon: PhosphorMagnifyingGlass,
  Settings: PhosphorGear,
  Shapes: PhosphorShapes,
  Sun: PhosphorSun,
  Terminal: PhosphorTerminal,
  Trash2: PhosphorTrash,
  TriangleAlertIcon: PhosphorWarningCircle,
  Underline: PhosphorTextUnderline,
  Wifi: PhosphorWifiHigh,
  X: PhosphorX,
  Zap: PhosphorLightning,
}

const REMIX_ICON_MAP: Record<AppIconName, GenericIconComponent> = {
  AlertCircle: RiAlertLine,
  ArrowLeftRight: RiArrowLeftRightLine,
  Bold: RiBold,
  BookmarkIcon: RiBookmarkLine,
  CheckCircle2: RiCheckboxCircleLine,
  CheckIcon: RiCheckLine,
  ChevronDownIcon: RiArrowDownSLine,
  ChevronLeft: RiArrowLeftSLine,
  ChevronUpIcon: RiArrowUpSLine,
  Circle: RiCheckboxBlankCircleLine,
  CircleCheckIcon: RiCheckboxCircleLine,
  Download: RiDownloadLine,
  Eye: RiEyeLine,
  FileText: RiFileTextLine,
  FolderOpen: RiFolderOpenLine,
  Image: RiImageLine,
  InfoIcon: RiInformationLine,
  Italic: RiItalic,
  Loader2Icon: RiLoader4Line,
  Minus: RiSubtractLine,
  Moon: RiMoonLine,
  OctagonXIcon: RiCloseCircleLine,
  Package: RiArchiveLine,
  Pin: RiPushpinLine,
  PinOff: RiUnpinLine,
  Plus: RiAddLine,
  RefreshCw: RiRefreshLine,
  Save: RiSaveLine,
  SearchIcon: RiSearchLine,
  Settings: RiSettings3Line,
  Shapes: RiShapesLine,
  Sun: RiSunLine,
  Terminal: RiTerminalBoxLine,
  Trash2: RiDeleteBinLine,
  TriangleAlertIcon: RiAlertLine,
  Underline: RiUnderline,
  Wifi: RiWifiLine,
  X: RiCloseLine,
  Zap: RiFlashlightLine,
}

const HUGE_ICON_MAP: Record<AppIconName, IconSvgElement> = {
  AlertCircle: HugeAlertCircleIcon,
  ArrowLeftRight: HugeArrowLeftRightIcon,
  Bold: HugeTextBoldIcon,
  BookmarkIcon: HugeBookmark01Icon,
  CheckCircle2: HugeCheckmarkCircle01Icon,
  CheckIcon: HugeTick02Icon,
  ChevronDownIcon: HugeArrowDown01Icon,
  ChevronLeft: HugeArrowLeft01Icon,
  ChevronUpIcon: HugeArrowUp01Icon,
  Circle: HugeCircleIcon,
  CircleCheckIcon: HugeCheckmarkCircle01Icon,
  Download: HugeDownload01Icon,
  Eye: HugeViewIcon,
  FileText: HugeFile01Icon,
  FolderOpen: HugeFolderOpenIcon,
  Image: HugeImage01Icon,
  InfoIcon: HugeInformationCircleIcon,
  Italic: HugeTextItalicIcon,
  Loader2Icon: HugeLoading03Icon,
  Minus: HugeMinusSignIcon,
  Moon: HugeMoon02Icon,
  OctagonXIcon: HugeCancelCircleIcon,
  Package: HugePackageIcon,
  Pin: HugePinIcon,
  PinOff: HugePinOffIcon,
  Plus: HugePlusSignIcon,
  RefreshCw: HugeRefreshIcon,
  Save: HugeFloppyDiskIcon,
  SearchIcon: HugeSearch01Icon,
  Settings: HugeSettings01Icon,
  Shapes: HugeShapesIcon,
  Sun: HugeSun01Icon,
  Terminal: HugeComputerTerminal01Icon,
  Trash2: HugeDelete02Icon,
  TriangleAlertIcon: HugeAlertCircleIcon,
  Underline: HugeTextUnderlineIcon,
  Wifi: HugeWifi01Icon,
  X: HugeCancel01Icon,
  Zap: HugeZapIcon,
}

function normalizeStrokeWidth(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value
  }

  if (typeof value === "string") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return 2
}

function renderIcon(name: AppIconName, iconLibrary: IconLibraryName, props: AppIconProps) {
  if (iconLibrary === "tabler") {
    const Icon = TABLER_ICON_MAP[name]
    return <Icon {...(props as Record<string, unknown>)} />
  }

  if (iconLibrary === "phosphor") {
    const Icon = PHOSPHOR_ICON_MAP[name]
    const { strokeWidth: _strokeWidth, ...rest } = props
    return <Icon {...(rest as Record<string, unknown>)} />
  }

  if (iconLibrary === "remixicon") {
    const Icon = REMIX_ICON_MAP[name]
    const { strokeWidth: _strokeWidth, ...rest } = props
    return <Icon {...(rest as Record<string, unknown>)} />
  }

  if (iconLibrary === "hugeicons") {
    const icon = HUGE_ICON_MAP[name]
    const { color, ...rest } = props
    return (
      <HugeiconsIcon
        icon={icon}
        strokeWidth={normalizeStrokeWidth(props.strokeWidth)}
        primaryColor={typeof color === "string" ? color : undefined}
        {...(rest as Record<string, unknown>)}
      />
    )
  }

  const Icon = LUCIDE_ICON_MAP[name]
  return <Icon {...props} />
}

interface DynamicIconProps extends AppIconProps {
  name: AppIconName
  iconLibrary?: IconLibraryName
}

export function AppIcon({ name, iconLibrary, ...props }: DynamicIconProps) {
  const { iconLibrary: contextIconLibrary } = useStyle()
  const activeIconLibrary = iconLibrary ?? contextIconLibrary
  return renderIcon(name, activeIconLibrary, props)
}

function createIcon(name: AppIconName) {
  const Icon = (props: AppIconProps) => <AppIcon name={name} {...props} />
  Icon.displayName = name
  return Icon
}

export type AppIconComponent = ComponentType<AppIconProps>
export type LucideIcon = AppIconComponent

export const AlertCircle = createIcon("AlertCircle")
export const ArrowLeftRight = createIcon("ArrowLeftRight")
export const Bold = createIcon("Bold")
export const BookmarkIcon = createIcon("BookmarkIcon")
export const CheckCircle2 = createIcon("CheckCircle2")
export const CheckIcon = createIcon("CheckIcon")
export const ChevronDownIcon = createIcon("ChevronDownIcon")
export const ChevronLeft = createIcon("ChevronLeft")
export const ChevronUpIcon = createIcon("ChevronUpIcon")
export const Circle = createIcon("Circle")
export const CircleCheckIcon = createIcon("CircleCheckIcon")
export const Download = createIcon("Download")
export const Eye = createIcon("Eye")
export const FileText = createIcon("FileText")
export const FolderOpen = createIcon("FolderOpen")
export const Image = createIcon("Image")
export const InfoIcon = createIcon("InfoIcon")
export const Italic = createIcon("Italic")
export const Loader2Icon = createIcon("Loader2Icon")
export const Minus = createIcon("Minus")
export const Moon = createIcon("Moon")
export const OctagonXIcon = createIcon("OctagonXIcon")
export const Package = createIcon("Package")
export const Pin = createIcon("Pin")
export const PinOff = createIcon("PinOff")
export const Plus = createIcon("Plus")
export const RefreshCw = createIcon("RefreshCw")
export const Save = createIcon("Save")
export const SearchIcon = createIcon("SearchIcon")
export const Settings = createIcon("Settings")
export const Shapes = createIcon("Shapes")
export const Sun = createIcon("Sun")
export const Terminal = createIcon("Terminal")
export const Trash2 = createIcon("Trash2")
export const TriangleAlertIcon = createIcon("TriangleAlertIcon")
export const Underline = createIcon("Underline")
export const Wifi = createIcon("Wifi")
export const X = createIcon("X")
export const Zap = createIcon("Zap")
