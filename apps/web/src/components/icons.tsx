import type { ReactNode } from "react";

export interface IconProps {
  size?: number;
  className?: string;
}

function StrokeIcon({
  size = 24,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

function FillIcon({
  size = 24,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

export function House(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 11 12 4.4l7.5 6.6" />
      <path d="M6.4 9.8V19.7h4.3v-5.3h2.6v5.3h4.3V9.8" />
    </StrokeIcon>
  );
}

export function MusicNoteList(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" />
      <circle cx="5.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function HandRaised(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.2 12.2V6.6a1.5 1.5 0 0 1 3 0v4.2" />
      <path d="M12.2 10.8V4.8a1.5 1.5 0 0 1 3 0v6" />
      <path d="M15.2 10.8V6.4a1.5 1.5 0 0 1 3 0v6.8" />
      <path d="M18.2 10.6V9.2a1.4 1.4 0 0 1 2.8 0V14c0 3.6-2.8 6-6.2 6-2.2 0-3.8-1-5.2-3L6.2 12a1.4 1.4 0 0 1 2.3-1.6l.7.9" />
    </StrokeIcon>
  );
}

export function Gearshape(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
    </StrokeIcon>
  );
}

export function Magnifyingglass(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M15.8 15.8 20.5 20.5" />
    </StrokeIcon>
  );
}

export function ChevronLeft(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M14.7 5.8 8.5 12l6.2 6.2" />
    </StrokeIcon>
  );
}

export function ChevronRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.3 5.8 15.5 12l-6.2 6.2" />
    </StrokeIcon>
  );
}

export function Download(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </StrokeIcon>
  );
}

export function Play(props: IconProps) {
  return (
    <FillIcon {...props}>
      <path d="M8.5 5.8v12.4L19 12z" />
    </FillIcon>
  );
}

export function Pause(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="7" y="5.5" width="3.4" height="13" rx="1" />
      <rect x="13.6" y="5.5" width="3.4" height="13" rx="1" />
    </FillIcon>
  );
}

export function BackwardEnd(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="5" y="5" width="2.4" height="14" rx="1" />
      <path d="M20 5.5v13L8.8 12z" />
    </FillIcon>
  );
}

export function ForwardEnd(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="16.6" y="5" width="2.4" height="14" rx="1" />
      <path d="M4 5.5v13L15.2 12z" />
    </FillIcon>
  );
}

export function SpeakerWave(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 9.6v4.8h3l4.4 3.5V6.1L7.5 9.6z" />
      <path d="M15.4 9.2a4 4 0 0 1 0 5.6" />
      <path d="M17.7 7a7.4 7.4 0 0 1 0 10" />
    </StrokeIcon>
  );
}

export function ArrowUpRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M7 17 17 7" />
      <path d="M9.3 7H17v7.7" />
    </StrokeIcon>
  );
}

export function XmarkCircle(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
    </StrokeIcon>
  );
}

export function WifiSlash(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 3.5l17 17" />
      <path d="M5.2 9.8a12.2 12.2 0 0 1 3.4-2" />
      <path d="M8.9 13.2a7.6 7.6 0 0 1 3-1.5" />
      <circle cx="12" cy="17.4" r="0.7" fill="currentColor" stroke="none" />
      <path d="M15.5 7.6a12.2 12.2 0 0 1 3.3 2.2" />
      <path d="M15.7 11.6a7.6 7.6 0 0 1 2.6 1.6" />
    </StrokeIcon>
  );
}

export function Sync(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1" />
      <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1" />
      <path d="M17.5 3.8v3.3h-3.3" />
      <path d="M6.5 20.2v-3.3h3.3" />
    </StrokeIcon>
  );
}

export function Trash(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.2h5V7" />
      <path d="M6.6 7l.9 12h9l.9-12" />
      <path d="M10.2 10.5V16M13.8 10.5V16" />
    </StrokeIcon>
  );
}

export function CatMark({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M 396 145 C 412 158 428 183 438 202 C 455 203 470 206 485 211 C 503 195 525 183 544 179 C 547 202 546 228 538 250 C 542 267 553 286 562 300 C 570 313 566 326 557 337 C 543 356 522 368 497 376 C 475 383 453 392 453 406 C 453 422 490 439 520 451 C 575 479 609 516 633 561 C 654 603 653 644 633 677 C 616 706 593 724 565 738 C 627 722 686 691 724 647 C 758 608 772 563 765 519 C 758 468 745 428 709 401 C 684 383 655 375 644 360 C 634 347 635 333 645 324 C 655 315 668 314 682 317 C 725 325 763 353 792 391 C 822 431 837 477 835 530 C 834 597 813 657 772 705 C 720 766 641 811 558 823 C 488 834 424 824 366 799 C 309 771 265 725 241 669 C 216 614 200 554 204 505 C 208 453 229 411 263 372 C 285 342 299 314 315 284 C 329 260 343 235 350 211 C 360 179 379 155 392 145 C 393 144 395 144 396 145 Z" />
    </svg>
  );
}

export function Star(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z" />
    </StrokeIcon>
  );
}

export function StarFill(props: IconProps) {
  return (
    <FillIcon {...props}>
      <path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z" />
    </FillIcon>
  );
}
