import { puppeteer } from '@pipedream/browsers';

export default defineComponent({
  name: "Scrape SWE-bench Lite Leaderboard",
  description: "Scrapes the SWE-bench Lite website to extract model data from the leaderboard table including names, scores, and other relevant details",
  type: "action",
  async run({ $ }) {
    const browser = await puppeteer.browser();
    
    try {
      const page = await browser.newPage();
      
      // Navigate to the SWE-bench Lite website
      await page.goto('https://www.swebench.com/#lite', {
        waitUntil: 'networkidle2',
        timeout: 30000
      });
      
      // Wait for the leaderboard table to load
      await page.waitForSelector('table', { timeout: 15000 });
      
      // Extract the leaderboard data
      const leaderboardData = await page.evaluate(() => {
        const tables = document.querySelectorAll('table');
        const results = [];
        
        // Find the main leaderboard table (usually the first or most prominent one)
        for (const table of tables) {
          const rows = table.querySelectorAll('tr');
          if (rows.length < 2) continue; // Skip tables with no data rows
          
          const headers = [];
          const headerRow = rows[0];
          const headerCells = headerRow.querySelectorAll('th, td');
          
          // Extract headers
          headerCells.forEach(cell => {
            headers.push(cell.textContent.trim());
          });
          
          // Extract data rows
          for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            const cells = row.querySelectorAll('td, th');
            
            if (cells.length === 0) continue;
            
            const rowData = {};
            cells.forEach((cell, index) => {
              const header = headers[index] || `column_${index}`;
              let cellText = cell.textContent.trim();
              
              // Try to parse numbers
              if (cellText && !isNaN(cellText) && cellText !== '') {
                const num = parseFloat(cellText);
                if (!isNaN(num)) {
                  cellText = num;
                }
              }
              
              rowData[header] = cellText;
            });
            
            // Only add rows that have meaningful data
            if (Object.values(rowData).some(val => val && val !== '')) {
              results.push(rowData);
            }
          }
          
          // If we found data, break (assuming first table with data is the leaderboard)
          if (results.length > 0) break;
        }
        
        return results;
      });
      
      // Also extract any additional metadata about the page
      const pageMetadata = await page.evaluate(() => {
        return {
          title: document.title,
          url: window.location.href,
          lastUpdated: new Date().toISOString(),
          totalModels: document.querySelectorAll('table tr').length - 1 // Subtract header row
        };
      });
      
      await browser.close();
      
      const totalModels = leaderboardData.length;
      
      $.export("$summary", `Successfully scraped SWE-bench Lite leaderboard with ${totalModels} model${totalModels === 1 ? '' : 's'}`);
      
      return {
        metadata: pageMetadata,
        models: leaderboardData,
        count: totalModels
      };
      
    } catch (error) {
      await browser.close();
      throw new Error(`Failed to scrape SWE-bench website: ${error.message}`);
    }
  }
});