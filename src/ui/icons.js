import {
  Activity, Axis3D, Bot, Box, Check, ChevronDown, ChevronRight, CircleDashed, createIcons,
  Download, Eye, EyeOff, Focus, FolderOpen, Grid2X2, List, ListTree, MapPin, Maximize,
  Minimize, Minus, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen,
  PanelRightClose, PanelRightOpen, Pause, Play, Plus, RotateCcw, Route, Save, Settings2,
  SkipBack, SkipForward, SlidersHorizontal, StepForward, Trash2, X,
} from 'lucide';

const icons = {
  Activity, Axis3d: Axis3D, Bot, Box, Check, ChevronDown, ChevronRight, CircleDashed, Download, Eye,
  EyeOff, Focus, FolderOpen, Grid2x2: Grid2X2, List, ListTree, MapPin, Maximize, Minimize, Minus,
  PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen, PanelRightClose,
  PanelRightOpen, Pause, Play, Plus, RotateCcw, Route, Save, Settings2, SkipBack,
  SkipForward, SlidersHorizontal, StepForward, Trash2, X,
};

export function hydrateIcons() {
  createIcons({ icons, attrs: { 'aria-hidden': 'true', 'stroke-width': 1.65 } });
  document.querySelectorAll('svg[data-lucide]').forEach((icon) => icon.removeAttribute('data-lucide'));
}

export function changeIcon(button, name) {
  if (button.dataset.icon === name) return;
  button.dataset.icon = name;
  const icon = document.createElement('i');
  icon.dataset.lucide = name;
  const old = button.querySelector('svg, i');
  if (old) old.replaceWith(icon);
  else button.prepend(icon);
  hydrateIcons();
}
