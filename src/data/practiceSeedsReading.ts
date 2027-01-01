// Hand-written reading passages for Unlimited Practice. Every question is answerable from its
// passage. The `evidence` of each question is a sentence copied exactly from the passage.
// Wrong options are plausible but contradicted by the passage or not supported by it.

import type { ReadingSeed } from './practiceSeedTypes';

export const READING_SEED_LIST: ReadingSeed[] = [
  // ---------------- Beginner ----------------
  {
    id: 'rb01', level: 'Beginner',
    passage: 'Tom has a small garden behind his house. Every Saturday he plants new flowers and waters the vegetables. His neighbour, Mrs Rao, often brings him seeds from her trips to the market. Last summer, their tomatoes were bigger than their hands.',
    questions: [
      { kind: 'factual', prompt: 'What does Tom do every Saturday?', correct: 'He plants flowers and waters the vegetables', wrong: ['He sells vegetables at the market', 'He visits Mrs Rao’s shop', 'He cuts the grass in the evening'], evidence: 'Every Saturday he plants new flowers and waters the vegetables.' },
      { kind: 'inference', prompt: 'What can you infer about Mrs Rao?', correct: 'She enjoys helping Tom with his garden', wrong: ['She does not like gardens', 'She works in a shop near Tom’s house', 'She grows tomatoes for a living'], evidence: 'His neighbour, Mrs Rao, often brings him seeds from her trips to the market.' },
      { kind: 'vocabulary', prompt: 'In the passage, “waters” most nearly means…', correct: 'gives water to', wrong: ['swims in', 'cuts down', 'sells'], evidence: 'Every Saturday he plants new flowers and waters the vegetables.' },
    ],
  },
  {
    id: 'rb02', level: 'Beginner',
    passage: 'The library near my school is open every day except Monday. It has a quiet room for studying and a children’s corner with picture books. On Thursdays, a teacher reads stories aloud at four o’clock. Students can borrow up to five books at a time.',
    questions: [
      { kind: 'factual', prompt: 'How many books can a student borrow at one time?', correct: 'Up to five books', wrong: ['Up to three books', 'Up to ten books', 'Up to two books'], evidence: 'Students can borrow up to five books at a time.' },
      { kind: 'factual', prompt: 'Which day is the library closed?', correct: 'The library is closed on Monday', wrong: ['The library is closed on Thursday', 'The library is closed on Sunday', 'The library is closed on Saturday'], evidence: 'The library near my school is open every day except Monday.' },
      { kind: 'vocabulary', prompt: 'In the passage, “aloud” most nearly means…', correct: 'so that people can hear', wrong: ['in secret', 'very quickly', 'without any words'], evidence: 'On Thursdays, a teacher reads stories aloud at four o’clock.' },
    ],
  },
  {
    id: 'rb03', level: 'Beginner',
    passage: 'Ananya wanted a bicycle for her birthday. Her parents saved money for three months. On the day, they gave her a blue bicycle with a small bell. She rode it around the park until the sun went down.',
    questions: [
      { kind: 'factual', prompt: 'How long did Ananya’s parents save money?', correct: 'For three months', wrong: ['For one week', 'For one year', 'For six months'], evidence: 'Her parents saved money for three months.' },
      { kind: 'factual', prompt: 'What did Ananya receive?', correct: 'A blue bicycle', wrong: ['A red bicycle', 'A new park', 'A bell only'], evidence: 'On the day, they gave her a blue bicycle with a small bell.' },
      { kind: 'inference', prompt: 'How did Ananya feel about her present?', correct: 'She was very happy with it', wrong: ['She was angry about it', 'She did not want it', 'She was scared of it'], evidence: 'She rode it around the park until the sun went down.' },
    ],
  },
  {
    id: 'rb04', level: 'Beginner',
    passage: 'Our class went to the zoo last Friday. We saw lions, elephants and a family of monkeys. The guide told us that monkeys use their tails to hold onto branches. After lunch, we drew pictures of our favourite animals.',
    questions: [
      { kind: 'factual', prompt: 'What did the class do after lunch?', correct: 'They drew pictures of their favourite animals', wrong: ['They fed the monkeys', 'They went home early', 'They watched a film'], evidence: 'After lunch, we drew pictures of our favourite animals.' },
      { kind: 'factual', prompt: 'What did the guide explain?', correct: 'How monkeys use their tails', wrong: ['Why lions sleep all day', 'When the zoo opened', 'How to cook lunch'], evidence: 'The guide told us that monkeys use their tails to hold onto branches.' },
      { kind: 'vocabulary', prompt: 'In the passage, “guide” most nearly means…', correct: 'a person who shows visitors around', wrong: ['a map of the city', 'a kind of animal', 'a teacher of drawing'], evidence: 'The guide told us that monkeys use their tails to hold onto branches.' },
    ],
  },
  {
    id: 'rb05', level: 'Beginner',
    passage: 'Rahul does not like cold weather. In winter, he wears a thick jacket and two pairs of socks. He drinks hot soup at lunch and walks quickly to keep warm. In summer, however, he goes swimming every afternoon.',
    questions: [
      { kind: 'factual', prompt: 'What does Rahul do to keep warm in winter?', correct: 'He wears thick clothes and drinks hot soup', wrong: ['He goes swimming', 'He stays in bed all day', 'He visits a cold country'], evidence: 'In winter, he wears a thick jacket and two pairs of socks.' },
      { kind: 'inference', prompt: 'Which season does Rahul prefer?', correct: 'Summer', wrong: ['Winter', 'Spring', 'Autumn'], evidence: 'In summer, however, he goes swimming every afternoon.' },
      { kind: 'vocabulary', prompt: 'In the passage, “however” signals…', correct: 'a change from what was said before', wrong: ['an agreement with the previous point', 'a list of examples', 'the end of the story'], evidence: 'In summer, however, he goes swimming every afternoon.' },
    ],
  },
  {
    id: 'rb06', level: 'Beginner',
    passage: 'The new bus route starts at the station and ends at the hospital. It stops at the market, the school and the post office. The buses run every twenty minutes from six in the morning until nine at night.',
    questions: [
      { kind: 'factual', prompt: 'How often do the buses run?', correct: 'Every twenty minutes', wrong: ['Every hour', 'Every ten minutes', 'Every two hours'], evidence: 'The buses run every twenty minutes from six in the morning until nine at night.' },
      { kind: 'factual', prompt: 'Where does the new bus route start?', correct: 'The route starts at the station', wrong: ['The route starts at the market', 'The route starts at the school', 'The route starts at the post office'], evidence: 'The new bus route starts at the station and ends at the hospital.' },
      { kind: 'inference', prompt: 'What is the main purpose of the new route?', correct: 'To connect several places in the town', wrong: ['To carry goods to the port', 'To replace the railway', 'To take tourists to the mountains'], evidence: 'It stops at the market, the school and the post office.' },
    ],
  },
  {
    id: 'rb07', level: 'Beginner',
    passage: 'Grandfather keeps a notebook by his bed. Every night he writes down one thing that made him happy that day. Last week he wrote about a phone call from his daughter and a walk in the rain. He says the notebook makes him smile.',
    questions: [
      { kind: 'factual', prompt: 'What does Grandfather write about each night?', correct: 'One thing that made him happy that day', wrong: ['The weather for the next day', 'His plans for the week', 'The books he has read'], evidence: 'Every night he writes down one thing that made him happy that day.' },
      { kind: 'factual', prompt: 'What did he write about last week?', correct: 'A phone call and a walk in the rain', wrong: ['A trip to the sea', 'A visit to the doctor', 'A new car'], evidence: 'Last week he wrote about a phone call from his daughter and a walk in the rain.' },
      { kind: 'vocabulary', prompt: 'In the passage, “keeps” most nearly means…', correct: 'has and looks after', wrong: ['loses', 'sells', 'throws away'], evidence: 'Grandfather keeps a notebook by his bed.' },
    ],
  },
  {
    id: 'rb08', level: 'Beginner',
    passage: 'Lina started swimming lessons in June. At first she was afraid of the deep end. After three weeks, her teacher let her swim across the pool without help. Now she swims every Saturday with her friends.',
    questions: [
      { kind: 'factual', prompt: 'What was Lina afraid of at first?', correct: 'The deep end of the pool', wrong: ['The cold water', 'The swimming teacher', 'Her own friends'], evidence: 'At first she was afraid of the deep end.' },
      { kind: 'factual', prompt: 'When does Lina swim now?', correct: 'Every Saturday', wrong: ['Every Monday', 'Every day after school', 'Only in June'], evidence: 'Now she swims every Saturday with her friends.' },
      { kind: 'inference', prompt: 'How did Lina’s confidence change?', correct: 'It grew after she practised for several weeks', wrong: ['It dropped after the lessons', 'It never changed', 'It disappeared when she made friends'], evidence: 'After three weeks, her teacher let her swim across the pool without help.' },
    ],
  },
  {
    id: 'rb09', level: 'Beginner',
    passage: 'The shop on the corner sells fresh fruit and vegetables. The owner, Mr Das, gets the fruit from the farms outside the town. Every morning he arranges the apples in neat rows. Customers say his mangoes are the sweetest in the area.',
    questions: [
      { kind: 'factual', prompt: 'Where does Mr Das get his fruit?', correct: 'From farms outside the town', wrong: ['From a factory in the city', 'From the shop next door', 'From a market in another country'], evidence: 'The owner, Mr Das, gets the fruit from the farms outside the town.' },
      { kind: 'factual', prompt: 'What do customers say about the mangoes?', correct: 'They are the sweetest in the area', wrong: ['They are too expensive', 'They are always sour', 'They are sold out each day'], evidence: 'Customers say his mangoes are the sweetest in the area.' },
      { kind: 'vocabulary', prompt: 'In the passage, “neat” most nearly means…', correct: 'tidy and in order', wrong: ['very small', 'very cheap', 'very loud'], evidence: 'Every morning he arranges the apples in neat rows.' },
    ],
  },
  {
    id: 'rb10', level: 'Beginner',
    passage: 'Kavya and her brother share a room. Each night they take turns to choose the bedtime story. Her brother likes stories about animals, while Kavya prefers stories about the sea. On weekends, they read together on the balcony.',
    questions: [
      { kind: 'factual', prompt: 'What kind of story does Kavya prefer?', correct: 'Stories about the sea', wrong: ['Stories about animals', 'Stories about space', 'Stories about kings'], evidence: 'Her brother likes stories about animals, while Kavya prefers stories about the sea.' },
      { kind: 'factual', prompt: 'When and where do they read together?', correct: 'On weekends, on the balcony', wrong: ['Every morning, in the kitchen', 'On school days, in the garden', 'Only in summer, in the library'], evidence: 'On weekends, they read together on the balcony.' },
      { kind: 'inference', prompt: 'How do Kavya and her brother decide on the bedtime story?', correct: 'They take turns choosing', wrong: ['Their parents always choose', 'They choose the same story every night', 'They never read a story'], evidence: 'Each night they take turns to choose the bedtime story.' },
    ],
  },
  {
    id: 'rb11', level: 'Beginner',
    passage: 'The class held a small science fair in the hall. Meera showed a model volcano that bubbled when she added vinegar. Arjun built a simple battery from a lemon and two metal strips. Everyone agreed that the fair was fun.',
    questions: [
      { kind: 'factual', prompt: 'What made Meera’s volcano bubble?', correct: 'Adding vinegar to the volcano', wrong: ['Adding lemon juice to the volcano', 'Adding water from the hall to the volcano', 'Adding sugar to the volcano'], evidence: 'Meera showed a model volcano that bubbled when she added vinegar.' },
      { kind: 'factual', prompt: 'What did Arjun build?', correct: 'A simple battery', wrong: ['A model volcano', 'A small bridge', 'A kitchen table'], evidence: 'Arjun built a simple battery from a lemon and two metal strips.' },
      { kind: 'vocabulary', prompt: 'In the passage, “strips” most nearly means…', correct: 'long thin pieces', wrong: ['large flat boards', 'small round balls', 'soft cloths'], evidence: 'Arjun built a simple battery from a lemon and two metal strips.' },
    ],
  },
  {
    id: 'rb12', level: 'Beginner',
    passage: 'My aunt works at a hospital in the city. She starts at seven in the morning and finishes at three in the afternoon. On her days off, she likes to cook for the whole family. Her lemon rice is my favourite dish.',
    questions: [
      { kind: 'factual', prompt: 'What time does my aunt start work?', correct: 'At seven in the morning', wrong: ['At nine in the morning', 'At three in the afternoon', 'At midnight'], evidence: 'She starts at seven in the morning and finishes at three in the afternoon.' },
      { kind: 'factual', prompt: 'What does the writer like best?', correct: 'Her aunt’s lemon rice', wrong: ['Working at the hospital', 'Visiting the city', 'Cooking on weekdays'], evidence: 'Her lemon rice is my favourite dish.' },
      { kind: 'inference', prompt: 'What does the aunt probably do on her days off?', correct: 'She spends time cooking for her family', wrong: ['She works an extra shift', 'She stays at the hospital', 'She travels abroad for work'], evidence: 'On her days off, she likes to cook for the whole family.' },
    ],
  },
  {
    id: 'rb13', level: 'Beginner',
    passage: 'It was raining when the train arrived. Suresh did not have an umbrella, so he waited under the roof of the station. After ten minutes, the rain stopped and the sun came out. He walked home happily with wet shoes.',
    questions: [
      { kind: 'factual', prompt: 'Why did Suresh wait under the roof?', correct: 'He did not have an umbrella', wrong: ['He was waiting for a friend', 'The train was late', 'He wanted to buy a ticket'], evidence: 'Suresh did not have an umbrella, so he waited under the roof of the station.' },
      { kind: 'factual', prompt: 'What happened after ten minutes?', correct: 'The rain stopped', wrong: ['The train left', 'It began to snow', 'Suresh bought an umbrella'], evidence: 'After ten minutes, the rain stopped and the sun came out.' },
      { kind: 'vocabulary', prompt: 'In the passage, “roof” refers to…', correct: 'the top covering of the station', wrong: ['the floor of the train', 'the front door of the house', 'the wall of the platform'], evidence: 'Suresh did not have an umbrella, so he waited under the roof of the station.' },
    ],
  },
  {
    id: 'rb14', level: 'Beginner',
    passage: 'Our village has a small pond in the middle. In the mornings, farmers bring their cows there to drink. Children fly kites on the grass beside it in the evening. The pond is clean because the village council cleans it every month.',
    questions: [
      { kind: 'factual', prompt: 'When and why do farmers bring their cows to the pond?', correct: 'In the mornings, to drink', wrong: ['At night, to swim', 'In the evenings, to swim', 'Only at harvest time, to cool down'], evidence: 'In the mornings, farmers bring their cows there to drink.' },
      { kind: 'factual', prompt: 'Who cleans the pond?', correct: 'The village council', wrong: ['The farmers', 'The children', 'A company from the city'], evidence: 'The pond is clean because the village council cleans it every month.' },
      { kind: 'inference', prompt: 'What is the pond probably like for the village?', correct: 'An important place for daily life', wrong: ['A dangerous place that is closed', 'A place only for swimming', 'A new feature built recently'], evidence: 'Children fly kites on the grass beside it in the evening.' },
    ],
  },

  // ---------------- Intermediate ----------------
  {
    id: 'ri01', level: 'Intermediate',
    passage: 'Many cities are introducing shared bicycles to reduce traffic. Riders unlock a bike with a phone, ride it to their destination and leave it at a marked station. Supporters say the scheme is cheap and healthy. However, critics point out that bikes are often left on pavements and block walkways.',
    questions: [
      { kind: 'factual', prompt: 'How do riders unlock a shared bicycle?', correct: 'They unlock it with a phone', wrong: ['They unlock it with a key card from the city office', 'They unlock it with a coin at the station', 'They unlock it with a password written on the seat'], evidence: 'Riders unlock a bike with a phone, ride it to their destination and leave it at a marked station.' },
      { kind: 'factual', prompt: 'What problem do critics mention?', correct: 'Bikes are left on pavements and block walkways', wrong: ['Bikes are too expensive to repair', 'Riders refuse to wear helmets', 'Stations are too far from the city centre'], evidence: 'However, critics point out that bikes are often left on pavements and block walkways.' },
      { kind: 'inference', prompt: 'What is the writer’s attitude to the scheme?', correct: 'Balanced, noting both benefits and problems', wrong: ['Completely opposed to it', 'Uninterested in the topic', 'Certain that it will fail'], evidence: 'Supporters say the scheme is cheap and healthy.' },
    ],
  },
  {
    id: 'ri02', level: 'Intermediate',
    passage: 'The museum has reopened after a two-year renovation. Its new galleries display sculptures that were once kept in storage. The entrance fee has been reduced for students, and guided tours now run in five languages. Visitors have praised the improved lighting in the older halls.',
    questions: [
      { kind: 'factual', prompt: 'Why were some sculptures not on display before?', correct: 'They had been kept in storage', wrong: ['They were being cleaned abroad', 'They had been sold to another museum', 'They were too large for the halls'], evidence: 'Its new galleries display sculptures that were once kept in storage.' },
      { kind: 'factual', prompt: 'What change affects students?', correct: 'The entrance fee has been reduced', wrong: ['The museum now opens at night', 'Students can take sculptures home', 'Guided tours are free for everyone'], evidence: 'The entrance fee has been reduced for students, and guided tours now run in five languages.' },
      { kind: 'vocabulary', prompt: 'In the passage, “renovation” most nearly means…', correct: 'major repair and improvement of a building', wrong: ['a formal opening ceremony', 'a change of museum staff', 'a new entrance fee'], evidence: 'The museum has reopened after a two-year renovation.' },
    ],
  },
  {
    id: 'ri03', level: 'Intermediate',
    passage: 'Coffee growers in the hills have started to plant shade trees among their bushes. The trees protect the plants from strong sun and help the soil keep moisture. Growers say the harvest is smaller in the first years but more reliable later. Buyers increasingly pay more for coffee grown in this way.',
    questions: [
      { kind: 'factual', prompt: 'Why do growers plant shade trees?', correct: 'To protect the bushes from strong sun and keep soil moist', wrong: ['To attract tourists to the hills', 'To make the coffee sweeter', 'To replace the bushes'], evidence: 'The trees protect the plants from strong sun and help the soil keep moisture.' },
      { kind: 'factual', prompt: 'What do growers say about the harvest?', correct: 'It is smaller at first but more reliable later', wrong: ['It is larger at first but less reliable', 'It is unchanged for many years', 'It has stopped completely'], evidence: 'Growers say the harvest is smaller in the first years but more reliable later.' },
      { kind: 'inference', prompt: 'Why might buyers pay more for this coffee?', correct: 'Because it is grown in a way they value', wrong: ['Because it is cheaper to transport', 'Because it is sold only in the hills', 'Because it has no flavour'], evidence: 'Buyers increasingly pay more for coffee grown in this way.' },
    ],
  },
  {
    id: 'ri04', level: 'Intermediate',
    passage: 'For most of the twentieth century, the town’s main employer was a steel mill. When the mill closed, many families left for larger cities. Today, the town is trying to attract small technology firms, which need little space and employ a few dozen people each. The local college has started courses in software design to prepare residents.',
    questions: [
      { kind: 'factual', prompt: 'What happened when the steel mill closed?', correct: 'Many families moved to larger cities', wrong: ['The mill was turned into a museum', 'The town built a new steel plant', 'The college closed its doors'], evidence: 'When the mill closed, many families left for larger cities.' },
      { kind: 'factual', prompt: 'What kind of firms is the town trying to attract?', correct: 'Small technology firms', wrong: ['Large steel manufacturers', 'Shipping companies', 'Tourist hotels'], evidence: 'Today, the town is trying to attract small technology firms, which need little space and employ a few dozen people each.' },
      { kind: 'vocabulary', prompt: 'In the passage, “attract” most nearly means…', correct: 'to bring in and encourage to come', wrong: ['to push away', 'to pay back', 'to examine closely'], evidence: 'Today, the town is trying to attract small technology firms, which need little space and employ a few dozen people each.' },
    ],
  },
  {
    id: 'ri05', level: 'Intermediate',
    passage: 'The school introduced a reading programme last year. Each student must read for thirty minutes a day and record the books in a log. Teachers say the log has helped students notice which subjects they enjoy most. Some parents, however, feel that the programme takes time away from homework.',
    questions: [
      { kind: 'factual', prompt: 'What must each student do every day?', correct: 'Read for thirty minutes and record the books', wrong: ['Write a summary of each lesson', 'Bring a book to the morning assembly', 'Read aloud for one hour'], evidence: 'Each student must read for thirty minutes a day and record the books in a log.' },
      { kind: 'factual', prompt: 'What concern do some parents have?', correct: 'It takes time away from homework', wrong: ['It costs too much money', 'It is too difficult for young children', 'It encourages students to skip school'], evidence: 'Some parents, however, feel that the programme takes time away from homework.' },
      { kind: 'inference', prompt: 'What do teachers believe the log shows?', correct: 'Which subjects students enjoy most', wrong: ['Which students have the best handwriting', 'How many books the library owns', 'Which teachers work the longest hours'], evidence: 'Teachers say the log has helped students notice which subjects they enjoy most.' },
    ],
  },
  {
    id: 'ri06', level: 'Intermediate',
    passage: 'Walking to school has become less common in many towns. Parents worry about traffic, and children spend more time indoors. Some schools now run “walking buses”, where a supervised group walks a fixed route each morning. Early results suggest that children arrive more alert and energetic.',
    questions: [
      { kind: 'factual', prompt: 'What is a “walking bus”?', correct: 'A supervised group that walks a fixed route', wrong: ['A bus that carries students on foot', 'A bus lane reserved for pedestrians', 'A walking club that meets at weekends'], evidence: 'Some schools now run “walking buses”, where a supervised group walks a fixed route each morning.' },
      { kind: 'factual', prompt: 'Why has walking to school become less common?', correct: 'Parents worry about traffic', wrong: ['Schools have moved further away', 'Children prefer cycling', 'Walking is now banned'], evidence: 'Parents worry about traffic, and children spend more time indoors.' },
      { kind: 'inference', prompt: 'What do the early results suggest?', correct: 'Walking helps children feel more awake', wrong: ['Walking makes children late for school', 'Walking has no effect on children', 'Walking is only useful in summer'], evidence: 'Early results suggest that children arrive more alert and energetic.' },
    ],
  },
  {
    id: 'ri07', level: 'Intermediate',
    passage: 'The bakery on Hill Road is famous for its sourdough bread. The owner, Ms Iyer, begins baking at four each morning. She uses a starter that is more than a decade old. Although the process is slow, she refuses to use faster methods because she believes they change the taste.',
    questions: [
      { kind: 'factual', prompt: 'When does Ms Iyer begin baking?', correct: 'At four in the morning', wrong: ['At six in the evening', 'At noon', 'At seven in the morning'], evidence: 'The owner, Ms Iyer, begins baking at four each morning.' },
      { kind: 'factual', prompt: 'Why does Ms Iyer refuse faster methods?', correct: 'She believes they change the taste', wrong: ['They are too expensive', 'They are illegal in the city', 'Her customers asked her not to'], evidence: 'Although the process is slow, she refuses to use faster methods because she believes they change the taste.' },
      { kind: 'vocabulary', prompt: 'In the passage, “starter” most nearly means…', correct: 'a mixture of yeast and flour kept for making bread', wrong: ['a small loaf served before dinner', 'a worker who opens the bakery', 'a type of oven'], evidence: 'She uses a starter that is more than a decade old.' },
    ],
  },
  {
    id: 'ri08', level: 'Intermediate',
    passage: 'Pollination is the process by which pollen moves from one flower to another. Many plants depend on insects, birds or the wind to carry pollen. Without pollination, many fruits and seeds would not develop. Scientists are concerned that the number of wild bees has fallen in recent decades.',
    questions: [
      { kind: 'factual', prompt: 'What does pollination allow plants to do?', correct: 'Develop fruits and seeds', wrong: ['Grow taller in the wind', 'Change colour in spring', 'Survive without water'], evidence: 'Without pollination, many fruits and seeds would not develop.' },
      { kind: 'factual', prompt: 'What concern do scientists have?', correct: 'The number of wild bees has fallen', wrong: ['Birds are eating too many seeds', 'The wind has become too strong', 'Flowers are growing too quickly'], evidence: 'Scientists are concerned that the number of wild bees has fallen in recent decades.' },
      { kind: 'inference', prompt: 'Why would fewer bees be a problem for farmers?', correct: 'Fewer crops would develop fruit', wrong: ['Farmers would have to buy more pollen', 'Plants would grow in colder places', 'Wind would carry seeds further'], evidence: 'Without pollination, many fruits and seeds would not develop.' },
    ],
  },
  {
    id: 'ri09', level: 'Intermediate',
    passage: 'The hostel cafeteria has changed its menu this term. Meals now include more vegetables and fewer fried dishes. Students voted on the new options, and the most popular suggestion was a daily soup. The kitchen staff will review the results at the end of the month.',
    questions: [
      { kind: 'factual', prompt: 'What is the main change to the menu?', correct: 'More vegetables and fewer fried dishes', wrong: ['More fried dishes and fewer vegetables', 'Meals are now served outside', 'Breakfast has been removed'], evidence: 'Meals now include more vegetables and fewer fried dishes.' },
      { kind: 'factual', prompt: 'What was the most popular suggestion?', correct: 'A daily soup', wrong: ['A weekly dessert', 'A new coffee machine', 'Longer lunch breaks'], evidence: 'Students voted on the new options, and the most popular suggestion was a daily soup.' },
      { kind: 'vocabulary', prompt: 'In the passage, “review” most nearly means…', correct: 'examine and assess', wrong: ['repeat a lesson', 'write a letter of complaint', 'close a restaurant'], evidence: 'The kitchen staff will review the results at the end of the month.' },
    ],
  },
  {
    id: 'ri10', level: 'Intermediate',
    passage: 'Cyclones are large rotating storms that form over warm ocean water. Meteorologists track them with satellites and aircraft. Early warnings give coastal communities time to move people to shelters. Even so, strong winds and heavy rain can still damage homes and roads.',
    questions: [
      { kind: 'factual', prompt: 'Where do cyclones form?', correct: 'Over warm ocean water', wrong: ['Over high mountains', 'Over frozen lakes', 'Inside large cities'], evidence: 'Cyclones are large rotating storms that form over warm ocean water.' },
      { kind: 'factual', prompt: 'How are cyclones tracked?', correct: 'With satellites and aircraft', wrong: ['With ships sent to the storm', 'With radio signals from villages', 'With local farmers'], evidence: 'Meteorologists track them with satellites and aircraft.' },
      { kind: 'inference', prompt: 'What is the main benefit of early warnings?', correct: 'People have time to move to safety', wrong: ['Storms become weaker', 'Roads are repaired before the storm', 'Rain is prevented from falling'], evidence: 'Early warnings give coastal communities time to move people to shelters.' },
    ],
  },
  {
    id: 'ri11', level: 'Intermediate',
    passage: 'The old textile mill in the town centre has been converted into apartments and offices. Its tall brick walls have been kept, but the machinery was removed. Residents say the building now feels lively, with cafés on the ground floor. Some historians, however, regret the loss of the original equipment.',
    questions: [
      { kind: 'factual', prompt: 'What happened to the old textile mill?', correct: 'It was converted into apartments and offices', wrong: ['It was demolished completely', 'It became a public museum of machines', 'It was moved to another town'], evidence: 'The old textile mill in the town centre has been converted into apartments and offices.' },
      { kind: 'factual', prompt: 'What happened to the machinery in the building?', correct: 'The machinery was removed', wrong: ['The machinery was kept on the upper floors', 'The machinery was painted bright red', 'The machinery was left for the public to see'], evidence: 'Its tall brick walls have been kept, but the machinery was removed.' },
      { kind: 'inference', prompt: 'Why might some historians be unhappy?', correct: 'They lost the original equipment', wrong: ['The cafés are too expensive', 'The walls were painted', 'The building is too tall'], evidence: 'Some historians, however, regret the loss of the original equipment.' },
    ],
  },
  {
    id: 'ri12', level: 'Intermediate',
    passage: 'A good night’s sleep is important for memory. During sleep, the brain sorts and stores what was learned during the day. Students who study late and sleep little often remember less the next morning. Experts recommend a regular bedtime to improve learning.',
    questions: [
      { kind: 'factual', prompt: 'What does the brain do during sleep?', correct: 'It sorts and stores what was learned', wrong: ['It stops all memory', 'It prepares the body for exercise', 'It plans the next day’s lessons'], evidence: 'During sleep, the brain sorts and stores what was learned during the day.' },
      { kind: 'factual', prompt: 'What do experts recommend?', correct: 'A regular bedtime', wrong: ['Studying all night before exams', 'Drinking coffee before bed', 'Sleeping during lessons'], evidence: 'Experts recommend a regular bedtime to improve learning.' },
      { kind: 'inference', prompt: 'What is likely to happen to students who study late and sleep little?', correct: 'They may remember less the next day', wrong: ['They will learn faster the next day', 'They will sleep better the next night', 'They will stop attending school'], evidence: 'Students who study late and sleep little often remember less the next morning.' },
    ],
  },
  {
    id: 'ri13', level: 'Intermediate',
    passage: 'The river festival attracts visitors from across the region. Boats decorated with lights float down the river at dusk. Local families prepare sweets and set up stalls along the bank. Organisers hope the festival will encourage people to care for the river.',
    questions: [
      { kind: 'factual', prompt: 'When and how do the boats float down the river?', correct: 'At dusk, decorated with lights', wrong: ['At dawn, decorated with flags', 'At noon, decorated with flowers', 'In the middle of the night, decorated with candles'], evidence: 'Boats decorated with lights float down the river at dusk.' },
      { kind: 'factual', prompt: 'What do local families do for the festival?', correct: 'They prepare sweets and set up stalls', wrong: ['They build the boats', 'They clean the river bank only', 'They sell tickets to the boats'], evidence: 'Local families prepare sweets and set up stalls along the bank.' },
      { kind: 'inference', prompt: 'What is one aim of the festival?', correct: 'To make people take care of the river', wrong: ['To raise money for a new bridge', 'To move the festival to another town', 'To stop boats from using the river'], evidence: 'Organisers hope the festival will encourage people to care for the river.' },
    ],
  },
  {
    id: 'ri14', level: 'Intermediate',
    passage: 'Many people believe that online reviews are always honest. In fact, some businesses pay people to write favourable comments. Readers can protect themselves by checking several sources and looking for reviews that describe specific details. A review that is vague or repetitive may be less trustworthy.',
    questions: [
      { kind: 'factual', prompt: 'What do some businesses do, according to the passage?', correct: 'Pay people to write favourable reviews', wrong: ['Remove all negative comments from websites', 'Hire journalists to test their products', 'Close their websites to new visitors'], evidence: 'In fact, some businesses pay people to write favourable comments.' },
      { kind: 'factual', prompt: 'How can readers protect themselves?', correct: 'By checking several sources', wrong: ['By ignoring all reviews', 'By writing their own reviews', 'By trusting only the first review'], evidence: 'Readers can protect themselves by checking several sources and looking for reviews that describe specific details.' },
      { kind: 'vocabulary', prompt: 'In the passage, “vague” most nearly means…', correct: 'unclear and without detail', wrong: ['very angry', 'extremely long', 'strongly recommended'], evidence: 'A review that is vague or repetitive may be less trustworthy.' },
    ],
  },

  // ---------------- Advanced ----------------
  {
    id: 'ra01', level: 'Advanced',
    passage: 'Economists have long debated whether cities make people more productive. Dense urban areas allow workers to exchange ideas quickly, which some studies link to higher wages. Yet the same density raises housing costs, which can drive away the very people whose skills a city needs. The balance, therefore, depends heavily on how housing is planned.',
    questions: [
      { kind: 'factual', prompt: 'According to the passage, what effect does density have on wages?', correct: 'Some studies link it to higher wages', wrong: ['It always reduces wages', 'It has no connection to wages', 'It lowers wages only for skilled workers'], evidence: 'Dense urban areas allow workers to exchange ideas quickly, which some studies link to higher wages.' },
      { kind: 'inference', prompt: 'What problem does high density create for cities?', correct: 'It can push out workers with needed skills', wrong: ['It prevents the exchange of ideas', 'It reduces the number of jobs', 'It makes transport unnecessary'], evidence: 'Yet the same density raises housing costs, which can drive away the very people whose skills a city needs.' },
      { kind: 'vocabulary', prompt: 'In the passage, “balance” most nearly refers to…', correct: 'the outcome of competing effects', wrong: ['a tool for measuring weight', 'a fixed rule set by the government', 'a type of bank account'], evidence: 'The balance, therefore, depends heavily on how housing is planned.' },
    ],
  },
  {
    id: 'ra02', level: 'Advanced',
    passage: 'Archaeologists working near the river uncovered pottery that differs sharply from that of neighbouring settlements. The designs suggest a distinct craft tradition, possibly sustained by a small community that traded only occasionally with others. Such findings complicate the older view that the region was culturally uniform.',
    questions: [
      { kind: 'factual', prompt: 'What did the archaeologists find near the river?', correct: 'Pottery that differs from neighbouring settlements', wrong: ['Stone tools from a distant region', 'Written records of a trade agreement', 'The remains of a large city wall'], evidence: 'Archaeologists working near the river uncovered pottery that differs sharply from that of neighbouring settlements.' },
      { kind: 'inference', prompt: 'What do the findings suggest about the region?', correct: 'It was less culturally uniform than believed', wrong: ['It was entirely isolated from trade', 'It was ruled by a single empire', 'It had no craft traditions'], evidence: 'Such findings complicate the older view that the region was culturally uniform.' },
      { kind: 'vocabulary', prompt: 'In the passage, “distinct” most nearly means…', correct: 'clearly different', wrong: ['very old', 'carefully hidden', 'widely copied'], evidence: 'The designs suggest a distinct craft tradition, possibly sustained by a small community that traded only occasionally with others.' },
    ],
  },
  {
    id: 'ra03', level: 'Advanced',
    passage: 'The novel’s narrator insists that she is merely recording events, yet her choice of details betrays a strong bias. She lingers on the grievances of one family while passing quickly over the concerns of others. Readers who notice this gap are invited to question how any account of the past can be neutral.',
    questions: [
      { kind: 'factual', prompt: 'What does the narrator claim to be doing?', correct: 'Merely recording events', wrong: ['Arguing for a political cause', 'Writing a letter to a family', 'Correcting an earlier history book'], evidence: 'The novel’s narrator insists that she is merely recording events, yet her choice of details betrays a strong bias.' },
      { kind: 'inference', prompt: 'What does the passage imply about the narrator’s account?', correct: 'It is not entirely neutral', wrong: ['It is completely accurate', 'It is written by several narrators', 'It describes events in the future'], evidence: 'Readers who notice this gap are invited to question how any account of the past can be neutral.' },
      { kind: 'vocabulary', prompt: 'In the passage, “lingers” most nearly means…', correct: 'stays for a long time on', wrong: ['runs away from', 'forgets about', 'finishes quickly'], evidence: 'She lingers on the grievances of one family while passing quickly over the concerns of others.' },
    ],
  },
  {
    id: 'ra04', level: 'Advanced',
    passage: 'Reforms to the licensing system were intended to protect consumers, but their effects have been uneven. Smaller firms report that compliance costs have risen faster than their revenues. Larger competitors, by contrast, have absorbed the new requirements more easily and have strengthened their market position.',
    questions: [
      { kind: 'factual', prompt: 'What have smaller firms reported?', correct: 'Compliance costs have risen faster than their revenues', wrong: ['Their revenues have doubled', 'They have been exempted from the reforms', 'They have stopped competing with larger firms'], evidence: 'Smaller firms report that compliance costs have risen faster than their revenues.' },
      { kind: 'inference', prompt: 'What advantage have larger competitors gained?', correct: 'They can absorb the new requirements more easily', wrong: ['They were given public subsidies only', 'They have lowered their prices for consumers', 'They are no longer subject to licensing'], evidence: 'Larger competitors, by contrast, have absorbed the new requirements more easily and have strengthened their market position.' },
      { kind: 'vocabulary', prompt: 'In the passage, “absorbed” most nearly means…', correct: 'managed to cope with', wrong: ['soaked up in a liquid', 'ignored completely', 'reported to the authorities'], evidence: 'Larger competitors, by contrast, have absorbed the new requirements more easily and have strengthened their market position.' },
    ],
  },
  {
    id: 'ra05', level: 'Advanced',
    passage: 'Early cartographers often filled the blank areas of their maps with imaginary creatures and invented coastlines. Such decorations were not merely playful. They signalled the limits of what the mapmaker knew, and they reminded readers that a map is an interpretation rather than a mirror of the world.',
    questions: [
      { kind: 'factual', prompt: 'What did early cartographers often put in the blank areas of their maps?', correct: 'Imaginary creatures and invented coastlines', wrong: ['Exact measurements of distance', 'Notes about local trade', 'Copies of older maps'], evidence: 'Early cartographers often filled the blank areas of their maps with imaginary creatures and invented coastlines.' },
      { kind: 'inference', prompt: 'What did these decorations signal, according to the passage?', correct: 'The limits of the mapmaker’s knowledge', wrong: ['The map had been approved by the king', 'The map was intended only for children', 'The mapmaker had travelled widely'], evidence: 'They signalled the limits of what the mapmaker knew, and they reminded readers that a map is an interpretation rather than a mirror of the world.' },
      { kind: 'vocabulary', prompt: 'In the passage, “interpretation” most nearly means…', correct: 'a view shaped by a particular perspective', wrong: ['an exact copy of the original', 'a translation into another language', 'a legal document'], evidence: 'they reminded readers that a map is an interpretation rather than a mirror of the world.' },
    ],
  },
  {
    id: 'ra06', level: 'Advanced',
    passage: 'Public health campaigns often focus on individual behaviour, such as diet or exercise. Yet researchers argue that environmental factors, including access to safe housing and clean air, shape health outcomes just as strongly. A campaign that ignores these factors may achieve only modest results, however well intentioned it is.',
    questions: [
      { kind: 'factual', prompt: 'What do public health campaigns often focus on?', correct: 'Individual behaviour, such as diet or exercise', wrong: ['The design of city housing', 'The price of medicine', 'The quality of air in factories'], evidence: 'Public health campaigns often focus on individual behaviour, such as diet or exercise.' },
      { kind: 'inference', prompt: 'What does the passage suggest about campaigns that ignore environmental factors?', correct: 'They may have only limited success', wrong: ['They always succeed quickly', 'They are illegal in most countries', 'They reduce the need for housing'], evidence: 'A campaign that ignores these factors may achieve only modest results, however well intentioned it is.' },
      { kind: 'vocabulary', prompt: 'In the passage, “modest” most nearly means…', correct: 'limited in size or extent', wrong: ['humble and shy', 'dressed in simple clothes', 'strictly controlled'], evidence: 'A campaign that ignores these factors may achieve only modest results, however well intentioned it is.' },
    ],
  },
  {
    id: 'ra07', level: 'Advanced',
    passage: 'The orchestra’s decision to commission a new symphony from an unknown composer surprised many critics. The work was initially received with caution, yet audiences grew to admire its bold structure. Several later performances sold out, prompting the orchestra to record it for a wider public.',
    questions: [
      { kind: 'factual', prompt: 'What surprised many critics?', correct: 'The orchestra commissioned a symphony from an unknown composer', wrong: ['The orchestra cancelled its season', 'The orchestra moved to another city', 'The orchestra sold its instruments'], evidence: 'The orchestra’s decision to commission a new symphony from an unknown composer surprised many critics.' },
      { kind: 'factual', prompt: 'What did the orchestra do after later performances sold out?', correct: 'It decided to record it for a wider public', wrong: ['It cancelled the symphony', 'It hired a new conductor', 'It raised ticket prices'], evidence: 'Several later performances sold out, prompting the orchestra to record it for a wider public.' },
      { kind: 'inference', prompt: 'How did audience opinion of the symphony change?', correct: 'It became more favourable over time', wrong: ['It became more hostile', 'It never changed', 'It was forgotten after one concert'], evidence: 'The work was initially received with caution, yet audiences grew to admire its bold structure.' },
    ],
  },
  {
    id: 'ra08', level: 'Advanced',
    passage: 'The committee’s report was notable less for its conclusions than for its method. It relied on interviews with frontline staff, whose experiences were rarely captured in official data. Critics argued that such testimony is anecdotal. Supporters replied that it reveals problems which statistics alone would hide.',
    questions: [
      { kind: 'factual', prompt: 'What was unusual about the committee’s method?', correct: 'It relied on interviews with frontline staff', wrong: ['It used only official statistics', 'It avoided speaking to staff', 'It was carried out entirely by volunteers'], evidence: 'It relied on interviews with frontline staff, whose experiences were rarely captured in official data.' },
      { kind: 'inference', prompt: 'What is the main criticism of the interviews?', correct: 'They may be based on individual stories rather than evidence', wrong: ['They were too long to analyse', 'They were conducted in the wrong language', 'They took place in the wrong season'], evidence: 'Critics argued that such testimony is anecdotal.' },
      { kind: 'vocabulary', prompt: 'In the passage, “testimony” most nearly means…', correct: 'evidence given by people about their experiences', wrong: ['a formal promise made in court', 'a report written by a committee', 'a public apology'], evidence: 'Critics argued that such testimony is anecdotal.' },
    ],
  },
  {
    id: 'ra09', level: 'Advanced',
    passage: 'Coral reefs support a remarkable share of marine species despite covering a small fraction of the ocean floor. Their decline has therefore alarmed biologists, who warn that losing reefs would trigger cascading effects on fisheries and coastlines. Restoration projects have had mixed success, largely because the underlying causes of warming water remain unresolved.',
    questions: [
      { kind: 'factual', prompt: 'What do coral reefs support, according to the passage?', correct: 'A remarkable share of marine species', wrong: ['Most of the ocean floor', 'Only deep-sea fish', 'Large commercial ports'], evidence: 'Coral reefs support a remarkable share of marine species despite covering a small fraction of the ocean floor.' },
      { kind: 'inference', prompt: 'Why have restoration projects had mixed results?', correct: 'The causes of warming water have not been solved', wrong: ['There are not enough divers available', 'The reefs were restored in the wrong places', 'Fishing has been banned for too long'], evidence: 'Restoration projects have had mixed success, largely because the underlying causes of warming water remain unresolved.' },
      { kind: 'vocabulary', prompt: 'In the passage, “cascading” most nearly means…', correct: 'causing a chain of further effects', wrong: ['falling in a waterfall', 'shining brightly', 'moving in a circle'], evidence: 'losing reefs would trigger cascading effects on fisheries and coastlines.' },
    ],
  },
  {
    id: 'ra10', level: 'Advanced',
    passage: 'The transition from oral storytelling to written literature was gradual rather than abrupt. Many early written texts preserved the rhythms and repetitions of speech, which aided memorisation. Only later did writers begin to prize originality of phrasing as a mark of literary skill.',
    questions: [
      { kind: 'factual', prompt: 'What characterised the transition to written literature?', correct: 'It was gradual rather than abrupt', wrong: ['It happened overnight', 'It was led by a single author', 'It ended oral storytelling entirely'], evidence: 'The transition from oral storytelling to written literature was gradual rather than abrupt.' },
      { kind: 'factual', prompt: 'Why did early written texts keep the rhythms and repetitions of speech?', correct: 'They aided memorisation', wrong: ['They were required by law', 'They were easier to print', 'They were copied from foreign books'], evidence: 'Many early written texts preserved the rhythms and repetitions of speech, which aided memorisation.' },
      { kind: 'inference', prompt: 'What did writers later value more?', correct: 'Originality of phrasing', wrong: ['Repetition of familiar phrases', 'Long passages of speech', 'Texts that could be sung aloud'], evidence: 'Only later did writers begin to prize originality of phrasing as a mark of literary skill.' },
    ],
  },
  {
    id: 'ra11', level: 'Advanced',
    passage: 'Supporters of the reform argue that a more flexible curriculum will prepare students for an unpredictable economy. Critics reply that flexibility often means fewer shared standards, and therefore less comparability between schools. Both sides agree that the reform should be evaluated after several years rather than judged on early impressions.',
    questions: [
      { kind: 'factual', prompt: 'What do supporters of the reform argue?', correct: 'A more flexible curriculum prepares students for an unpredictable economy', wrong: ['Schools should return to fixed timetables', 'Students should study fewer subjects', 'Exams should be abolished'], evidence: 'Supporters of the reform argue that a more flexible curriculum will prepare students for an unpredictable economy.' },
      { kind: 'inference', prompt: 'What is the critics’ main concern?', correct: 'Fewer shared standards make schools harder to compare', wrong: ['Students will have too little free time', 'Teachers will be paid less', 'The reform will cost too much to begin'], evidence: 'Critics reply that flexibility often means fewer shared standards, and therefore less comparability between schools.' },
      { kind: 'vocabulary', prompt: 'In the passage, “comparability” most nearly means…', correct: 'the ability to be meaningfully compared', wrong: ['the quality of being equally expensive', 'the habit of repeating the same lesson', 'the right to choose a school'], evidence: 'Critics reply that flexibility often means fewer shared standards, and therefore less comparability between schools.' },
    ],
  },
  {
    id: 'ra12', level: 'Advanced',
    passage: 'Rivers rarely follow a single, fixed course over long periods. Floods can cut new channels, leaving abandoned meanders behind as lakes. Geologists therefore read old river beds as records of past climates. What appears to be a stable landscape is often the temporary result of slow, repeated shifts.',
    questions: [
      { kind: 'factual', prompt: 'What can floods do to a river?', correct: 'Cut new channels', wrong: ['Dry up the river permanently', 'Turn the river into a sea', 'Stop the river from moving'], evidence: 'Floods can cut new channels, leaving abandoned meanders behind as lakes.' },
      { kind: 'inference', prompt: 'Why do geologists study old river beds?', correct: 'They reveal information about past climates', wrong: ['They show where to build new bridges', 'They indicate where fish breed', 'They measure the speed of modern boats'], evidence: 'Geologists therefore read old river beds as records of past climates.' },
      { kind: 'vocabulary', prompt: 'In the passage, “abandoned” most nearly means…', correct: 'left behind and no longer used by the river', wrong: ['given up by a doctor', 'carefully cleaned and repaired', 'painted in bright colours'], evidence: 'Floods can cut new channels, leaving abandoned meanders behind as lakes.' },
    ],
  },
  {
    id: 'ra13', level: 'Advanced',
    passage: 'The museum’s curators have begun labelling objects with the names of the people who made them, rather than the collectors who acquired them. This change acknowledges that many artefacts were produced by anonymous workers. Some visitors find the new labels distracting, but curators argue that they restore a more honest account of the collection.',
    questions: [
      { kind: 'factual', prompt: 'What has changed in the museum’s labels?', correct: 'They now name the makers rather than the collectors', wrong: ['They now list the price of each object', 'They now show the age of each visitor', 'They now describe only the colours'], evidence: 'The museum’s curators have begun labelling objects with the names of the people who made them, rather than the collectors who acquired them.' },
      { kind: 'inference', prompt: 'Why did the curators make this change?', correct: 'To give a more honest account of who made the objects', wrong: ['To attract more visitors from abroad', 'To reduce the cost of the labels', 'To follow a rule from the government'], evidence: 'curators argue that they restore a more honest account of the collection.' },
      { kind: 'vocabulary', prompt: 'In the passage, “acquired” most nearly means…', correct: 'obtained or came to own', wrong: ['studied in detail', 'donated to charity', 'destroyed by accident'], evidence: 'The museum’s curators have begun labelling objects with the names of the people who made them, rather than the collectors who acquired them.' },
    ],
  },
  {
    id: 'ra14', level: 'Advanced',
    passage: 'The region’s wine industry depends on a fragile balance between climate and soil. A single unusually warm season can accelerate ripening and alter the character of the grapes. Winemakers have responded by planting a wider variety of vines, hoping that some will withstand future shifts in temperature.',
    questions: [
      { kind: 'factual', prompt: 'What can a single unusually warm season do?', correct: 'Accelerate ripening and change the character of the grapes', wrong: ['Destroy all the soil in the region', 'Stop the vines from growing', 'Make the wine industry move abroad'], evidence: 'A single unusually warm season can accelerate ripening and alter the character of the grapes.' },
      { kind: 'factual', prompt: 'How have winemakers responded?', correct: 'By planting a wider variety of vines', wrong: ['By importing grapes from other countries', 'By stopping production for a season', 'By building larger cellars underground'], evidence: 'Winemakers have responded by planting a wider variety of vines, hoping that some will withstand future shifts in temperature.' },
      { kind: 'inference', prompt: 'Why do winemakers plant many varieties?', correct: 'To increase the chance that some will survive temperature changes', wrong: ['To make the wine more expensive', 'To avoid the need for soil', 'To prepare for a ban on exports'], evidence: 'Winemakers have responded by planting a wider variety of vines, hoping that some will withstand future shifts in temperature.' },
    ],
  },
];
