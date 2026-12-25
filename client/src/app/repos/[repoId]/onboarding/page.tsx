import { OnboardingView } from "./_components/OnboardingView";

/* Route: /repos/:repoId/onboarding (Workspace → Onboarding Tour). Thin route entry —
   the tour lives under _components/OnboardingView. `/onboarding` is another screen:
   adding a repository. */
export default function OnboardingTourPage() {
  return <OnboardingView />;
}
