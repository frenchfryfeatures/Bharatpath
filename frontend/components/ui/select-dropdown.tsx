"use client";

import type { ReactNode } from "react";
import { Dropdown, type DropdownOption } from "./dropdown";

export type SelectOption = DropdownOption;

export interface SelectDropdownProps {
  id?: string;
  leading?: ReactNode;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  containerClassName?: string;
  className?: string;
}

/*
 * A filter-bar select: the shared custom `Dropdown` at the 40px height and
 * rounded-xl shape the filter bars use.
 */
export function SelectDropdown({
  id,
  leading,
  options,
  value,
  onChange,
  ariaLabel,
  placeholder,
  disabled,
  containerClassName = "",
  className = "",
}: SelectDropdownProps) {
  return (
    <Dropdown
      id={id}
      leading={leading}
      value={value}
      options={options}
      onChange={onChange}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      width="w-full"
      size="filter"
      className={containerClassName}
      buttonClassName={`border-[#dfe2e8] px-3.5 font-medium text-[#303747] hover:border-[#cfd3dc] focus:border-[#5b4fcf] focus:ring-[#5b4fcf]/20 ${className}`}
    />
  );
}
