import { NotificationsScreen } from "@/features/notifications/components/notifications-screen";
import { StudentPage } from "@/features/student/shell";

export default function StudentNotificationsPage() {
  return (
    // The extra bottom space keeps the last row clear of the assistant button.
    <StudentPage className="pb-24">
      <NotificationsScreen />
    </StudentPage>
  );
}
