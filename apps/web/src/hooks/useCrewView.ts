import { useSidebarCollapsed } from "~/components/ui/sidebar";
import { useClientSettings } from "~/hooks/useSettings";

/** With a Chief of Staff, closing the sidebar leaves the crew's faces and one plain conversation. */
export function useCrewView(): boolean {
  const enabled = useClientSettings((settings) => settings.chiefOfStaffEnabled);
  return useSidebarCollapsed() && enabled;
}
