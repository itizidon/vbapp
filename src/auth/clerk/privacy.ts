import { ClerkUserService } from "./users";
import { feedbackPreferences } from "../../privacy/preferences";
import { calculateAge } from "../../common/player-profile";
import { privatePlayer } from "./metadata";
export async function clerkCoachingAllowed(
  userId: string,
  users = new ClerkUserService(),
): Promise<boolean> {
  try {
    const user = await users.getUserById(userId, true);
    const age = calculateAge(privatePlayer(user).birthDate);
    return (
      age !== null &&
      age >= 18 &&
      feedbackPreferences(user).allowAiAnalysisOfReceivedFeedback
    );
  } catch {
    return false;
  }
}
