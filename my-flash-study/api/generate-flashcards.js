// Vercel Serverless Function: api/generate-flashcards.js
// This function handles AI-powered flashcard generation

export default async function handler(req, res) {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');

  // Handle CORS preflight request
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Get content from request body
    const { content } = req.body;

    // Validate input
    if (!content || content.trim().length === 0) {
      return res.status(400).json({ error: 'No content provided' });
    }

    // Get API key from environment variables
    const apiKey = process.env.ANTHROPIC_API_KEY;
    
    if (!apiKey) {
      console.error('ANTHROPIC_API_KEY not found in environment variables');
      return res.status(500).json({ 
        error: 'API key not configured. Please add ANTHROPIC_API_KEY to Vercel environment variables.' 
      });
    }

    console.log('=== Calling Anthropic API ===');
    console.log('Content length:', content.length);

    // Call Anthropic API
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        system: 'You are a JSON generator. You ONLY output valid JSON arrays. Never add explanations, markdown, or any text outside the JSON structure.',
        messages: [
          {
            role: 'user',
            content: `Generate exactly 10 educational flashcards from this text. Each flashcard must have a "question" and "answer" field.

TEXT:
${content.substring(0, 3000)}

OUTPUT FORMAT (return ONLY this, nothing else):
[{"question":"...","answer":"..."},{"question":"...","answer":"..."}]

Start your response with [ and end with ]. No markdown, no backticks, no explanations.`
          }
        ]
      })
    });

    console.log('API Response Status:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('API Error:', response.status, errorText);
      return res.status(500).json({ 
        error: `API error: ${response.status}`,
        details: errorText.substring(0, 200)
      });
    }

    const data = await response.json();
    console.log('API Response received');

    // Extract text from response
    let rawText = '';
    if (data.content && Array.isArray(data.content)) {
      rawText = data.content
        .filter(item => item.type === 'text')
        .map(item => item.text)
        .join('\n');
    } else {
      console.error('Unexpected response structure:', data);
      return res.status(500).json({ error: 'Unexpected API response structure' });
    }

    console.log('Raw text length:', rawText.length);
    console.log('Raw text preview:', rawText.substring(0, 100));

    // AGGRESSIVE JSON EXTRACTION - Try 5 different methods
    let flashcards = null;
    let cleanText = rawText.trim();

    // Method 1: Direct parse
    try {
      flashcards = JSON.parse(cleanText);
      console.log('✅ Method 1: Direct parse successful');
    } catch (e) {
      console.log('❌ Method 1 failed:', e.message);
    }

    // Method 2: Remove markdown code blocks
    if (!flashcards) {
      try {
        cleanText = rawText
          .replace(/```json\s*/g, '')
          .replace(/```\s*/g, '')
          .trim();
        flashcards = JSON.parse(cleanText);
        console.log('✅ Method 2: Remove markdown successful');
      } catch (e) {
        console.log('❌ Method 2 failed:', e.message);
      }
    }

    // Method 3: Extract array with regex
    if (!flashcards) {
      try {
        const arrayMatch = cleanText.match(/\[[\s\S]*\]/);
        if (arrayMatch) {
          flashcards = JSON.parse(arrayMatch[0]);
          console.log('✅ Method 3: Regex extraction successful');
        }
      } catch (e) {
        console.log('❌ Method 3 failed:', e.message);
      }
    }

    // Method 4: Remove everything before [ and after ]
    if (!flashcards) {
      try {
        const startIdx = cleanText.indexOf('[');
        const endIdx = cleanText.lastIndexOf(']');
        if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
          cleanText = cleanText.substring(startIdx, endIdx + 1);
          flashcards = JSON.parse(cleanText);
          console.log('✅ Method 4: Bracket extraction successful');
        }
      } catch (e) {
        console.log('❌ Method 4 failed:', e.message);
      }
    }

    // Method 5: Try to fix common JSON issues
    if (!flashcards) {
      try {
        cleanText = cleanText
          .replace(/,\s*]/g, ']')  // Remove trailing commas
          .replace(/,\s*}/g, '}')  // Remove trailing commas in objects
          .replace(/\n/g, ' ')      // Remove newlines
          .replace(/\r/g, '')       // Remove carriage returns
          .replace(/\t/g, ' ')      // Replace tabs with spaces
          .replace(/\s+/g, ' ');    // Collapse multiple spaces
        
        const startIdx = cleanText.indexOf('[');
        const endIdx = cleanText.lastIndexOf(']');
        if (startIdx !== -1 && endIdx !== -1) {
          cleanText = cleanText.substring(startIdx, endIdx + 1);
          flashcards = JSON.parse(cleanText);
          console.log('✅ Method 5: JSON cleanup successful');
        }
      } catch (e) {
        console.log('❌ Method 5 failed:', e.message);
      }
    }

    // If all methods failed
    if (!flashcards) {
      console.error('All parsing methods failed');
      console.error('Final clean text:', cleanText.substring(0, 500));
      return res.status(500).json({
        error: 'Could not parse flashcards from AI response',
        receivedText: rawText.substring(0, 500),
        hint: 'The AI may have returned invalid JSON. Try with shorter text.'
      });
    }

    // Validate it's an array
    if (!Array.isArray(flashcards)) {
      console.error('Result is not an array:', typeof flashcards);
      return res.status(500).json({
        error: 'AI response was not an array',
        receivedType: typeof flashcards
      });
    }

    // Validate and clean flashcards
    const validFlashcards = flashcards
      .filter(card => {
        // Must be an object with question and answer
        return card &&
               typeof card === 'object' &&
               card.question &&
               card.answer &&
               typeof card.question === 'string' &&
               typeof card.answer === 'string' &&
               card.question.trim().length > 0 &&
               card.answer.trim().length > 0;
      })
      .map(card => ({
        question: card.question.trim(),
        answer: card.answer.trim()
      }));

    console.log(`Total cards parsed: ${flashcards.length}`);
    console.log(`Valid cards: ${validFlashcards.length}`);

    if (validFlashcards.length === 0) {
      return res.status(500).json({
        error: 'No valid flashcards generated',
        parsedCards: flashcards.length,
        hint: 'Cards must have non-empty question and answer fields'
      });
    }

    // Success!
    console.log(`✅ SUCCESS: Generated ${validFlashcards.length} flashcards`);
    
    return res.status(200).json({ 
      flashcards: validFlashcards,
      count: validFlashcards.length
    });

  } catch (error) {
    console.error('=== FUNCTION ERROR ===');
    console.error('Error:', error.message);
    console.error('Stack:', error.stack);
    
    return res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      type: error.name
    });
  }
}
