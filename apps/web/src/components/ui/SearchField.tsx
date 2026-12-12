import { useRef, useState } from "react";
import { Magnifyingglass, XmarkCircle } from "../icons";

export function SearchField({
  value,
  onChange,
  placeholder = "搜索演出、城市、场馆、歌名…",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="flex min-h-11 items-center">
      <div className="flex h-9 w-full items-center rounded-control bg-fill px-2.5">
        <Magnifyingglass size={17} className="shrink-0 text-ink-2" />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          aria-label="搜索演出"
          className="h-9 w-full min-w-0 bg-transparent px-2 text-callout text-ink placeholder:text-ink-2 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {focused && value !== "" ? (
          <button
            type="button"
            aria-label="清除搜索"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
            className="relative flex h-9 w-9 shrink-0 items-center justify-center text-ink-2 after:absolute after:-inset-1 after:content-['']"
          >
            <XmarkCircle size={17} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
