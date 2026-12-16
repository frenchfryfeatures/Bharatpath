/**
 * BharatPath - Board Route (the "Invites" tab)
 *
 * The tab opens on Invites -- employer invitations to apply, which need an
 * answer (2026-12-15) -- and carries the candidate's applications board
 * beside it. `?view=applications` opens the second; anything else, the first.
 * Application updates, the profile's active-applications card and "see
 * board" after applying all ask for `applications`; a shortlist invitation
 * notification asks for nothing and lands on Invites.
 */
import { navigateToTab } from '@/utils/tabNavigation';
import React, { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ApplicationBoardScreen } from '@/screens/board/ApplicationBoardScreen';
import { InvitesScreen } from '@/screens/board/InvitesScreen';
import {
  BoardViewSwitch,
  boardViewFromParam,
  type BoardView,
} from '@/screens/board/BoardViewSwitch';
import { TabName } from '@/components/navigation/BottomTabBar';

export default function BoardRoute() {
  const router = useRouter();
  const { view: viewParam } = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<BoardView>(() => boardViewFromParam(viewParam));
  // A second visit with a different `view` (a notification, the profile card).
  useEffect(() => {
    setView(boardViewFromParam(viewParam));
  }, [viewParam]);

  const handleTabPress = (tab: TabName, href: string) => {
    navigateToTab(router, 'board', tab, href);
  };

  const handleApplicationPress = (appId: string) => {
    router.push({
      pathname: '/application-detail',
      params: { id: appId },
    } as any);
  };

  const viewSwitch = <BoardViewSwitch view={view} onChange={setView} />;

  if (view === 'invites') {
    return (
      <InvitesScreen
        activeTab="board"
        onTabPress={handleTabPress}
        viewSwitch={viewSwitch}
        onOpenApplication={handleApplicationPress}
        onOpenJob={(id) => router.push({ pathname: '/job-detail', params: { id } } as any)}
        onBrowseJobs={() => router.push('/jobs' as any)}
      />
    );
  }
  return (
    <ApplicationBoardScreen
      activeTab="board"
      onTabPress={handleTabPress}
      onApplicationPress={handleApplicationPress}
      viewSwitch={viewSwitch}
    />
  );
}
