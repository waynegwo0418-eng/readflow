export interface SpoilerFreeQuickPrompt {
  id: 'story-so-far' | 'character-map' | 'key-themes';
  label: string;
  prompt: string;
}

export function buildSpoilerFreeRecapPrompts({
  bookTitle,
  currentPage,
  isChineseLocale = false,
}: {
  bookTitle: string;
  currentPage: number;
  isChineseLocale?: boolean;
}): SpoilerFreeQuickPrompt[] {
  const safeTitle = bookTitle.trim() || (isChineseLocale ? '这本书' : 'this book');

  if (isChineseLocale) {
    const boundary = currentPage > 0 ? `第 ${currentPage} 页` : '我当前的阅读进度';
    return [
      {
        id: 'story-so-far',
        label: '剧情回顾（防剧透）',
        prompt: `请仅基于《${safeTitle}》截至${boundary}的内容，为我简要回顾目前已发生的剧情脉络。严禁剧透或暗示${boundary}之后的任何情节、反转或结局。`,
      },
      {
        id: 'character-map',
        label: '人物关系图谱',
        prompt: `请仅基于《${safeTitle}》截至${boundary}的内容，整理已登场的主要人物及他们目前的关系。严禁提前透露${boundary}之后的身份反转或人物命运。`,
      },
      {
        id: 'key-themes',
        label: '核心脉络梳理',
        prompt: `请仅基于《${safeTitle}》截至${boundary}的内容，梳理目前已出现的核心观点、母题或关键线索。严禁剧透${boundary}之后的任何内容。`,
      },
    ];
  }

  const boundary = currentPage > 0 ? `page ${currentPage}` : 'my current reading position';
  return [
    {
      id: 'story-so-far',
      label: 'Story So Far',
      prompt: `Summarize the story so far in "${safeTitle}" strictly up to ${boundary}. Do NOT reveal, hint at, or summarize any events, twists, or outcomes beyond ${boundary}.`,
    },
    {
      id: 'character-map',
      label: 'Character Map',
      prompt: `List the key characters introduced so far in "${safeTitle}" and their current relationships strictly up to ${boundary}. Do NOT reveal any character fates, twists, or developments beyond ${boundary}.`,
    },
    {
      id: 'key-themes',
      label: 'Key Themes',
      prompt: `Outline the core themes, ideas, or plot threads developed in "${safeTitle}" strictly up to ${boundary}. Do NOT mention anything beyond ${boundary}.`,
    },
  ];
}
