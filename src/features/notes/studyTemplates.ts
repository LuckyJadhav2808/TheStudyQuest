import { format } from "date-fns";

export interface StudyTemplate {
  id: string;
  label: string;
  description: string;
  build: (title: string) => string;
}

export const STUDY_TEMPLATES: StudyTemplate[] = [
  {
    id: "cornell",
    label: "Cornell Notes",
    description: "Cues, structured notes, and bottom summary",
    build: (title) =>
      `# ${title || "Lecture Topic"} — ${format(new Date(), "d MMM yyyy")}\n\n## Key Cues & Questions\n- What is the core mechanism?\n- How does it compare to alternatives?\n\n## Detailed Notes\n- **Concept 1:** \n- **Concept 2:** \n\n## Summary\n> Write a 2-sentence takeaway in your own words.\n`,
  },
  {
    id: "syllabus",
    label: "Syllabus Unit",
    description: "Imp points, remember this, and diagram block",
    build: (title) =>
      `# ${title || "Unit Title"}\n\n## Imp Points\n- **Definition:** \n- **Core Principles:** \n- **Real-world Example:** \n\n## Remember This\n> Exam hook or mnemonic here.\n\n\`\`\`mermaid\nflowchart TD\n  A["Input / Cause"] --> B["Core Process"]\n  B --> C["Outcome"]\n\`\`\`\n`,
  },
  {
    id: "formula",
    label: "Formula Sheet",
    description: "Equations, variables, and edge cases",
    build: (title) =>
      `# ${title || "Formula Sheet"}\n\n| Name | Formula | Units / Notes |\n| --- | --- | --- |\n| Example | $E = mc^2$ | Energy-mass |\n\n## Common Pitfalls\n- Check units before substituting.\n`,
  },
  {
    id: "daily",
    label: "Daily Study Log",
    description: "Today's goals, focus blocks, and review",
    build: () =>
      `# Study Log — ${format(new Date(), "EEEE, d MMM yyyy")}\n\n## Top 3 Goals\n- [ ] \n- [ ] \n- [ ] \n\n## Notes & Takeaways\n- \n\n## Tomorrow's Review\n- \n`,
  },
];
