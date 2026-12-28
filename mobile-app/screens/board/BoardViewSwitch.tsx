/**
 * The switch at the top of the Board tab (2026-12-15).
 *
 * The tab opens on Invites -- employer invitations to apply, which need an
 * answer -- and carries the applications board beside it. The web portal has
 * the two as separate pages (Invites, Board); the app has four tabs, so one
 * tab holds both.
 */
import React from 'react';
import { TabSwitch } from '@/components/navigation/TabSwitch';

export type BoardView = 'invites' | 'applications';

/** The view a route parameter names. Anything but `applications` is Invites. */
export function boardViewFromParam(value: string | string[] | undefined): BoardView {
  const first = Array.isArray(value) ? value[0] : value;
  return first === 'applications' ? 'applications' : 'invites';
}

const OPTIONS: { key: BoardView; label: string }[] = [
  { key: 'invites', label: 'Invites' },
  { key: 'applications', label: 'Applications' },
];

export function BoardViewSwitch({
  view,
  onChange,
}: {
  view: BoardView;
  onChange: (view: BoardView) => void;
}) {
  return <TabSwitch options={OPTIONS} selected={view} onChange={onChange} />;
}
