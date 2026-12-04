const MAX_TITLE_LENGTH = 70;

interface ListedEntry {
  title: string;
  url: string;
  note: string;
}

/** The whole address, since a hostname is not something a provider can open. */
export function describeEntry({ title, url, note }: ListedEntry) {
  const trimmedTitle = title.trim();
  const shortTitle =
    trimmedTitle.length > MAX_TITLE_LENGTH ? `${trimmedTitle.slice(0, MAX_TITLE_LENGTH)}...` : trimmedTitle;

  return `- ${shortTitle}${note}\n  ${url}`;
}

/** A line is dropped whole rather than cut, since half an address is not openable. */
export function blockWithinBudget({ heading, lines, budget }: { heading: string; lines: string[]; budget: number }) {
  const kept: string[] = [];
  let length = heading.length;
  for (const line of lines) {
    if (length + line.length + 1 > budget) {
      continue;
    }

    kept.push(line);
    length += line.length + 1;
  }

  if (kept.length === 0) {
    return "";
  }

  return [heading, ...kept].join("\n");
}
