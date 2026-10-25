// Shared by the React app and the Node server so both use the same rules.
export const CATEGORIES = ['3D Animation', '2D Animation', 'Concept Art', 'Motion Graphic', 'Others']
export const TOOLS = ['Blender', 'Maya', 'Rigging', 'ZBrush', 'Compositing', 'Substance Painter', 'Photoshop', 'Storyboarding']
export const BADGES = ['Sprout', 'Sapling', 'Ficus']
export const JOB_TYPES = ['Internship', 'Full-time', 'Freelance']
export const PROGRAMS = ['Animation', 'Multimedia & Networking', 'Other']
export const REPORT_REASONS = ['Plagiarism', 'Inappropriate', 'Spam', 'Wrong category']

// Requirements for each badge. nW = published works, ex = project experiences.
export function badgeRules(c, nW, ex) {
  const commercial = ex.some((x) => x.type === 'Commercial')
  return {
    Sprout: [['Active account', true], ['At least 1 published work', nW >= 1]],
    Sapling: [['Alumni status', c.status === 'Alumni'], ['At least 5 works + 1 project experience', nW >= 5 && ex.length >= 1]],
    Ficus: [['Commercial project experience', commercial], ['Complete portfolio & showreel', !!c.showreel && nW >= 5]],
  }
}
