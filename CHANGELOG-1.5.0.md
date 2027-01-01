# LexiFlow 1.5.0

## Learning content
- Daily practice now contains 30 exercises: five each for phrasal verbs, synonyms, antonyms, idioms, sentence arrangement, and paragraph arrangement.
- Category tabs show completion progress for each five-question set.
- Added grammar lessons for Past Perfect, Present Perfect Continuous, Second Conditional, Third Conditional, Conjunctions and Linking Words, and Punctuation.
- Expanded the grammar deep-dive section with a structured way to analyse sentence patterns, create examples, and self-check understanding.
- Reading vocabulary collection remains automatic for intermediate and advanced words when the reader submits a passage.

## Interface and performance
- Improved light-glass writing surfaces and disabled button contrast.
- Reduced backdrop-filter blur on smaller screens and added reduced-motion support.
- Preserved the existing dark-glass appearance and PWA configuration.

## Validation note
- TypeScript/TSX source files passed syntax transpilation checks.
- A full `npm run build` could not be completed in the packaging environment because dependency installation timed out. Run `npm install` and `npm run build` locally before deployment.
