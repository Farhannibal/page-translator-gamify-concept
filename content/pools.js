// Distractor pool for multiple-choice answers, grouped by part of speech so
// wrong answers look plausible (a noun is tested against other nouns, etc.).
// Words seen in the same sentence are mixed in too, which makes it harder.
const JQ_POOL = {
  noun: [
    'person', 'time; hour', 'day; sun', 'year', 'thing; matter', 'place', 'world; society', 'house; home',
    'school', 'company; office', 'friend', 'family', 'child', 'water', 'money', 'car', 'book', 'country',
    'city; town', 'work; job', 'name', 'word; language', 'question', 'answer', 'reason', 'problem',
    'heart; mind', 'body', 'face', 'eye', 'hand', 'voice', 'sky', 'mountain', 'river', 'tree',
    'flower', 'rain', 'morning', 'evening', 'night', 'season', 'food; meal', 'appearance; looks',
    'feeling; mood', 'future', 'past', 'story; talk', 'way; method', 'example', 'meaning', 'she; her',
    'I; me', 'you', 'everyone', 'this', 'that (over there)', 'teacher', 'student', 'doctor', 'shop; store'
  ],
  verb: [
    'to go', 'to come', 'to see; to look', 'to eat', 'to drink', 'to say', 'to do', 'to become',
    'to think', 'to know', 'to understand', 'to make', 'to buy', 'to sell', 'to read', 'to write',
    'to listen; to hear', 'to speak', 'to wait', 'to meet', 'to return', 'to enter', 'to leave; to go out',
    'to sleep', 'to wake up', 'to walk', 'to run', 'to stand', 'to sit', 'to open', 'to close',
    'to begin', 'to finish', 'to use', 'to forget', 'to remember', 'to learn', 'to teach', 'to live',
    'to die', 'to work', 'to play', 'to give', 'to receive', 'to take', 'to put; to place', 'to wear',
    'to carry', 'to change', 'to decide', 'to help', 'to look like; to resemble'
  ],
  adj: [
    'big; large', 'small; little', 'new', 'old (not for people)', 'good', 'bad', 'high; expensive', 'cheap',
    'long', 'short', 'hot', 'cold', 'warm', 'cool', 'fast; early', 'slow; late', 'many; a lot',
    'few; little', 'strong', 'weak', 'beautiful; clean', 'quiet', 'lively; busy', 'interesting; funny',
    'difficult', 'easy', 'happy; glad', 'sad', 'scary', 'kind; gentle', 'bright', 'dark', 'heavy',
    'light (weight)', 'far', 'near; close', 'delicious', 'important', 'famous', 'free; spare (time)',
    'young', 'busy'
  ],
  adverb: [
    'very', 'a little', 'always', 'sometimes', 'often', 'already', 'still; not yet', 'soon',
    'together', 'slowly', 'quickly', 'surely; certainly', 'probably', 'especially', 'again',
    'first; at first', 'suddenly', 'completely', 'quite; rather', 'just; exactly'
  ],
  other: [
    'hello', 'thank you', 'yes', 'no', 'please', 'excuse me', 'about; approximately',
    'and then', 'however', 'therefore', 'for example', 'each; every', 'all', 'some', 'what'
  ]
};
