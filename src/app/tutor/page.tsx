import { RouteShell } from "@/components/shell/RouteShell";
import { TutorWorkspace } from "@/features/tutor/TutorPage";

export default function TutorRoutePage() {
  return (
    <RouteShell>
      <TutorWorkspace />
    </RouteShell>
  );
}
