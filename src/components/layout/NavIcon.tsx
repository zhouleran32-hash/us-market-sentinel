import {
  Activity,
  Bell,
  BookOpen,
  Box,
  Briefcase,
  Calendar,
  ClipboardList,
  Compass,
  FlaskConical,
  GitBranch,
  HeartPulse,
  History,
  LayoutDashboard,
  Newspaper,
  Settings,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import type { NavItem } from "@/config/navigation";

export function NavIcon({
  name,
  className = "h-4 w-4 shrink-0",
}: {
  name: NavItem["iconName"];
  className?: string;
}) {
  switch (name) {
    case "layout-dashboard":
      return <LayoutDashboard className={className} aria-hidden="true" />;
    case "shield-alert":
      return <ShieldAlert className={className} aria-hidden="true" />;
    case "activity":
      return <Activity className={className} aria-hidden="true" />;
    case "git-branch":
      return <GitBranch className={className} aria-hidden="true" />;
    case "history":
      return <History className={className} aria-hidden="true" />;
    case "newspaper":
      return <Newspaper className={className} aria-hidden="true" />;
    case "compass":
      return <Compass className={className} aria-hidden="true" />;
    case "briefcase":
      return <Briefcase className={className} aria-hidden="true" />;
    case "calendar":
      return <Calendar className={className} aria-hidden="true" />;
    case "bell":
      return <Bell className={className} aria-hidden="true" />;
    case "clipboard-list":
      return <ClipboardList className={className} aria-hidden="true" />;
    case "book-open":
      return <BookOpen className={className} aria-hidden="true" />;
    case "flask-conical":
      return <FlaskConical className={className} aria-hidden="true" />;
    case "box":
      return <Box className={className} aria-hidden="true" />;
    case "trending-up":
      return <TrendingUp className={className} aria-hidden="true" />;
    case "shield-check":
      return <ShieldCheck className={className} aria-hidden="true" />;
    case "settings":
      return <Settings className={className} aria-hidden="true" />;
    case "heart-pulse":
      return <HeartPulse className={className} aria-hidden="true" />;
  }
}
