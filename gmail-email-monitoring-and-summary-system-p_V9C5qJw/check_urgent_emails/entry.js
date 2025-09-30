import gmail from "@pipedream/gmail"
import { axios } from "@pipedream/platform"

export default defineComponent({
  name: "Check for Ultra-Urgent Emails",
  description: "Monitors emails for ultra-urgent keywords and prepares data for phone call triggers based on emergency, crisis, compliance, and high-value scenarios",
  type: "action",
  props: {
    gmail,
    maxResults: {
      type: "integer",
      label: "Max Results",
      description: "Maximum number of recent emails to check",
      default: 20,
      min: 1,
      max: 100
    },
    timeframe: {
      type: "string",
      label: "Time Frame",
      description: "How far back to search for emails",
      options: [
        { label: "Last 1 hour", value: "1h" },
        { label: "Last 6 hours", value: "6h" },
        { label: "Last 24 hours", value: "1d" },
        { label: "Last 3 days", value: "3d" }
      ],
      default: "6h"
    },
    urgentKeywords: {
      type: "string[]",
      label: "Additional Urgent Keywords",
      description: "Additional keywords to check for urgency (beyond the default set)",
      optional: true,
      default: []
    },
    monetaryThreshold: {
      type: "integer",
      label: "High Value Monetary Threshold",
      description: "Dollar amount threshold for flagging high-value urgent matters",
      default: 10000,
      optional: true
    }
  },
  methods: {
    getTimeQuery(timeframe) {
      const timeMap = {
        "1h": "newer_than:1h",
        "6h": "newer_than:6h", 
        "1d": "newer_than:1d",
        "3d": "newer_than:3d"
      }
      return timeMap[timeframe] || "newer_than:6h"
    },
    
    getDefaultUrgentKeywords() {
      return [
        // Emergency & Crisis
        "EMERGENCY", "URGENT", "CRITICAL", "CRISIS", "DISASTER",
        "IMMEDIATE", "ASAP", "911", "SOS", "MAYDAY",
        
        // System Issues
        "DOWN", "OUTAGE", "FAILURE", "BROKEN", "CRASHED",
        "OFFLINE", "NOT WORKING", "SYSTEM FAILURE", "SERVER DOWN",
        
        // Business Critical
        "ESCALATION", "ESCALATE", "CLIENT COMPLAINT", "CUSTOMER COMPLAINT",
        "LAWSUIT", "LEGAL ACTION", "COMPLIANCE", "AUDIT", "BREACH",
        "SECURITY INCIDENT", "DATA BREACH", "HACKED", "COMPROMISED",
        
        // Financial
        "LOSS", "LOSSES", "FRAUD", "FRAUDULENT", "PAYMENT FAILED",
        "ACCOUNT FROZEN", "SUSPENDED", "TERMINATED",
        
        // Operational
        "PRODUCTION DOWN", "SITE DOWN", "SERVICE UNAVAILABLE",
        "CRITICAL ERROR", "FATAL ERROR", "CATASTROPHIC"
      ]
    },
    
    extractMonetaryAmounts(text) {
      const moneyRegex = /\$[\d,]+(?:\.\d{2})?|\$\s*\d+(?:,\d{3})*(?:\.\d{2})?|(?:USD|usd)\s*[\d,]+(?:\.\d{2})?|\d+(?:,\d{3})*(?:\.\d{2})?\s*(?:dollars|USD|usd)/gi
      const matches = text.match(moneyRegex) || []
      return matches.map(match => {
        const numStr = match.replace(/[^0-9.]/g, '')
        return parseFloat(numStr) || 0
      }).filter(amount => amount > 0)
    },
    
    async analyzeEmailUrgency(email, keywords, monetaryThreshold) {
      const subject = email.subject || ""
      const snippet = email.snippet || ""
      const allKeywords = [...this.getDefaultUrgentKeywords(), ...keywords]
      
      // Check for urgent keywords
      const subjectLower = subject.toLowerCase()
      const snippetLower = snippet.toLowerCase()
      const urgentKeywordMatches = allKeywords.filter(keyword => 
        subjectLower.includes(keyword.toLowerCase()) || snippetLower.includes(keyword.toLowerCase())
      )
      
      // Check for monetary amounts
      const monetaryAmounts = this.extractMonetaryAmounts(subject + " " + snippet)
      const highValueAmount = monetaryAmounts.find(amount => amount >= monetaryThreshold)
      
      // Use AI for deeper analysis
      const aiPrompt = `Analyze this email for ultra-urgent situations requiring immediate phone response:

Subject: ${subject}
Content: ${snippet}

Rate urgency level (1-10) and identify if this requires immediate phone contact for:
- Life safety emergencies
- Critical system failures affecting business operations  
- Legal/compliance urgent matters
- High-value client escalations
- Security incidents
- Time-sensitive crises

Respond with JSON: {"urgency_score": number, "requires_phone_call": boolean, "urgency_reasons": ["reason1", "reason2"], "recommended_action": "string"}`

      try {
        const aiResponse = await $.services.openai.completions.create({
          model: "gpt-4o",
          messages: [
            { role: "system", content: "You are an expert email triage assistant. Analyze emails for genuine ultra-urgent situations that require immediate human intervention via phone calls." },
            { role: "user", content: aiPrompt }
          ],
          temperature: 0.1,
          max_tokens: 500
        })
        
        const aiAnalysis = JSON.parse(aiResponse.choices[0].message.content)
        
        return {
          ...email,
          urgency_analysis: {
            keyword_matches: urgentKeywordMatches,
            monetary_amounts: monetaryAmounts,
            high_value_amount: highValueAmount,
            ai_urgency_score: aiAnalysis.urgency_score,
            requires_phone_call: aiAnalysis.requires_phone_call,
            urgency_reasons: aiAnalysis.urgency_reasons,
            recommended_action: aiAnalysis.recommended_action
          }
        }
      } catch (error) {
        // Fallback to keyword-based analysis if AI fails
        const keywordUrgencyScore = urgentKeywordMatches.length > 0 ? Math.min(urgentKeywordMatches.length * 2, 8) : 0
        const monetaryUrgencyScore = highValueAmount ? 6 : 0
        const totalScore = Math.max(keywordUrgencyScore, monetaryUrgencyScore)
        
        return {
          ...email,
          urgency_analysis: {
            keyword_matches: urgentKeywordMatches,
            monetary_amounts: monetaryAmounts,
            high_value_amount: highValueAmount,
            ai_urgency_score: totalScore,
            requires_phone_call: totalScore >= 6,
            urgency_reasons: urgentKeywordMatches.length > 0 ? ["Urgent keywords detected"] : [],
            recommended_action: totalScore >= 6 ? "Immediate phone follow-up required" : "Monitor situation"
          }
        }
      }
    }
  },
  async run({ $ }) {
    // Search for recent emails
    const query = `${this.getTimeQuery(this.timeframe)} in:inbox`
    
    const response = await axios($, {
      url: `https://gmail.googleapis.com/gmail/v1/users/me/messages`,
      headers: {
        Authorization: `Bearer ${this.gmail.$auth.oauth_access_token}`,
      },
      params: {
        q: query,
        maxResults: this.maxResults
      }
    })

    if (!response.messages || response.messages.length === 0) {
      $.export("$summary", "No emails found in the specified timeframe")
      return { ultra_urgent_emails: [], total_checked: 0 }
    }

    // Get full email details for each message
    const emailPromises = response.messages.map(async (message) => {
      const emailResponse = await axios($, {
        url: `https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}`,
        headers: {
          Authorization: `Bearer ${this.gmail.$auth.oauth_access_token}`,
        }
      })

      const headers = emailResponse.payload.headers
      const subject = headers.find(h => h.name === "Subject")?.value || ""
      const from = headers.find(h => h.name === "From")?.value || ""
      const date = headers.find(h => h.name === "Date")?.value || ""
      
      return {
        id: message.id,
        threadId: emailResponse.threadId,
        subject,
        from,
        date,
        snippet: emailResponse.snippet || ""
      }
    })

    const emails = await Promise.all(emailPromises)
    
    // Analyze each email for urgency
    const analyzedEmails = []
    for (const email of emails) {
      const analyzed = await this.analyzeEmailUrgency(
        email, 
        this.urgentKeywords || [], 
        this.monetaryThreshold || 10000
      )
      analyzedEmails.push(analyzed)
    }

    // Filter for ultra-urgent emails requiring phone calls
    const ultraUrgentEmails = analyzedEmails.filter(email => {
      const analysis = email.urgency_analysis
      return analysis.requires_phone_call && analysis.ai_urgency_score >= 6
    })

    // Sort by urgency score (highest first)
    ultraUrgentEmails.sort((a, b) => 
      b.urgency_analysis.ai_urgency_score - a.urgency_analysis.ai_urgency_score
    )

    const summary = ultraUrgentEmails.length > 0 
      ? `Found ${ultraUrgentEmails.length} ultra-urgent emails requiring immediate phone calls`
      : `Checked ${emails.length} emails - no ultra-urgent items found`
    
    $.export("$summary", summary)
    
    return {
      ultra_urgent_emails: ultraUrgentEmails.map(email => ({
        email_id: email.id,
        thread_id: email.threadId,
        subject: email.subject,
        from: email.from,
        date: email.date,
        urgency_score: email.urgency_analysis.ai_urgency_score,
        urgency_reasons: email.urgency_analysis.urgency_reasons,
        keyword_matches: email.urgency_analysis.keyword_matches,
        monetary_amounts: email.urgency_analysis.monetary_amounts,
        recommended_action: email.urgency_analysis.recommended_action,
        phone_call_priority: email.urgency_analysis.ai_urgency_score >= 8 ? "IMMEDIATE" : "HIGH"
      })),
      total_checked: emails.length,
      analysis_timestamp: new Date().toISOString()
    }
  }
})