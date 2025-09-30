import { axios } from "@pipedream/platform"

export default defineComponent({
  name: "Generate Email Summary",
  description: "Generate a formatted email summary with emojis, counts, and detailed breakdown of important emails including sender, subject, and key points",
  type: "action",
  props: {
    emails: {
      type: "string[]",
      label: "Emails",
      description: "Array of email objects as JSON strings. Each email should contain sender, subject, and content/body fields"
    },
    model: {
      type: "string",
      label: "AI Model",
      description: "OpenAI model to use for email analysis",
      options: [
        "gpt-4o",
        "gpt-4o-mini",
        "gpt-4-turbo",
        "gpt-3.5-turbo"
      ],
      default: "gpt-4o-mini"
    }
  },
  async run({ $ }) {
    if (!this.emails || this.emails.length === 0) {
      throw new Error("No emails provided for analysis")
    }

    // Parse email objects
    let parsedEmails = []
    try {
      parsedEmails = this.emails.map(email => {
        if (typeof email === 'string') {
          return JSON.parse(email)
        }
        return email
      })
    } catch (error) {
      throw new Error("Invalid email format. Please provide valid JSON objects for each email")
    }

    const totalEmails = parsedEmails.length

    // Create system prompt for email analysis
    const systemPrompt = `You are an expert email analyst. Analyze the provided emails and categorize them as:
    1. IMPORTANT: Emails requiring immediate attention, action items, or critical information
    2. NOTABLE: Interesting but non-urgent emails, newsletters, updates
    3. SPAM: Promotional, suspicious, or irrelevant emails
    
    For IMPORTANT emails, extract key points that explain why they need attention.
    
    Respond with a JSON object in this exact format:
    {
      "important": [
        {
          "sender": "sender email/name",
          "subject": "email subject", 
          "keyPoints": ["point 1", "point 2", "point 3"]
        }
      ],
      "notable": [
        {
          "sender": "sender email/name",
          "subject": "email subject"
        }
      ],
      "spam": [
        {
          "sender": "sender email/name",
          "subject": "email subject"
        }
      ]
    }`

    // Format emails for analysis
    const emailsForAnalysis = parsedEmails.map((email, index) => {
      return `Email ${index + 1}:
      From: ${email.sender || email.from || 'Unknown'}
      Subject: ${email.subject || 'No Subject'}
      Content: ${(email.content || email.body || email.text || '').substring(0, 500)}...
      ---`
    }).join('\n\n')

    // Analyze emails with OpenAI
    const response = await $.services.openai.completions.create({
      model: this.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Please analyze these ${totalEmails} emails:\n\n${emailsForAnalysis}` }
      ],
      temperature: 0.3,
      max_tokens: 2000
    })

    let analysis
    try {
      const content = response.choices[0].message.content
      analysis = JSON.parse(content)
    } catch (error) {
      throw new Error("Failed to parse AI analysis response")
    }

    // Generate formatted summary
    const importantCount = analysis.important?.length || 0
    const notableCount = analysis.notable?.length || 0  
    const spamCount = analysis.spam?.length || 0

    let formattedSummary = `📧 EMAIL SUMMARY REPORT
    
📊 **OVERVIEW**
• Total Emails: ${totalEmails}
• Important: ${importantCount} 🔴
• Notable: ${notableCount} 🟡
• Spam: ${spamCount} 🟥

`

    // Important emails section
    if (importantCount > 0) {
      formattedSummary += `🔴 **IMPORTANT EMAILS (${importantCount})**
`
      analysis.important.forEach((email, index) => {
        formattedSummary += `
${index + 1}. **From:** ${email.sender}
   **Subject:** ${email.subject}
   **Key Points:**
`
        email.keyPoints.forEach(point => {
          formattedSummary += `   • ${point}
`
        })
        formattedSummary += `
`
      })
    }

    // Notable emails section  
    if (notableCount > 0) {
      formattedSummary += `🟡 **NOTABLE EMAILS (${notableCount})**
`
      analysis.notable.forEach((email, index) => {
        formattedSummary += `${index + 1}. **From:** ${email.sender} | **Subject:** ${email.subject}
`
      })
      formattedSummary += `
`
    }

    // Spam emails section
    if (spamCount > 0) {
      formattedSummary += `🟥 **SPAM/LOW PRIORITY (${spamCount})**
`
      analysis.spam.forEach((email, index) => {
        formattedSummary += `${index + 1}. **From:** ${email.sender} | **Subject:** ${email.subject}
`
      })
    }

    formattedSummary += `
---
📈 **PRIORITY BREAKDOWN**
${importantCount > 0 ? `🔴 High Priority: ${importantCount} emails need immediate attention` : ''}
${notableCount > 0 ? `🟡 Medium Priority: ${notableCount} emails for review` : ''}  
${spamCount > 0 ? `🟥 Low Priority: ${spamCount} emails can be ignored` : ''}

Generated: ${new Date().toLocaleString()}`

    $.export("$summary", `Generated email summary for ${totalEmails} emails: ${importantCount} important, ${notableCount} notable, ${spamCount} spam`)

    return {
      summary: formattedSummary,
      stats: {
        totalEmails,
        importantCount,
        notableCount, 
        spamCount
      },
      analysis,
      generatedAt: new Date().toISOString()
    }
  }
})