/** What the Profile screen saves. */
export type ProfileForm = { fullName: string; phone: string; skill: string; bio: string; phoneLoaded: boolean };

/**
 * The profile update to send. When the saved phone number couldn't be loaded (my_phone() failed),
 * a blank phone box is left out, so saving never wipes the real number.
 */
export function profileUpdate(f: ProfileForm): { full_name: string; phone?: string; skill_level: string | null; bio: string | null } {
  const phone = f.phone.trim();
  return {
    full_name: f.fullName.trim(),
    ...(f.phoneLoaded || phone ? { phone } : {}),
    skill_level: f.skill || null,
    bio: f.bio.trim() || null,
  };
}
