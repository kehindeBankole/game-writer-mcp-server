import { McpAgent } from "agents/mcp";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

interface GameStory {
  storyId: string;
  prompt: string;
  story: string;
  genre: string;
  length: string;
  timestamp: number;
}


export class GameWriterProject {
  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      switch (path) {
        case "/save-story":
          return this.saveStory(await request.json());
        case "/get-story":
          const data = await request.json();
          return this.getStory(data.storyId);
        case "/get-all-stories":
          return this.getAllStories();
        default:
          return new Response("Not found", { status: 404 });
      }
    } catch (error) {
      return new Response(
        JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  private async saveStory(data: { storyId: string; prompt: string; story: string; genre: string; length: string }): Promise<Response> {
    const story: GameStory = {
      storyId: data.storyId,
      prompt: data.prompt,
      story: data.story,
      genre: data.genre,
      length: data.length,
      timestamp: Date.now()
    };

    await this.state.storage.put(`story:${data.storyId}`, story);
    
    return new Response(JSON.stringify(story), {
      headers: { "Content-Type": "application/json" }
    });
  }

  private async getStory(storyId: string): Promise<Response> {
    const story = await this.state.storage.get<GameStory>(`story:${storyId}`);
    
    if (!story) {
      return new Response(JSON.stringify({ error: "Story not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify(story), {
      headers: { "Content-Type": "application/json" }
    });
  }

  private async getAllStories(): Promise<Response> {
    const allEntries = await this.state.storage.list({ prefix: "story:" });
    const stories: GameStory[] = [];
    
    for (const [key, story] of allEntries) {
      stories.push(story as GameStory);
    }

    stories.sort((a, b) => b.timestamp - a.timestamp);

    return new Response(JSON.stringify(stories), {
      headers: { "Content-Type": "application/json" }
    });
  }
}

export class MyMCP extends McpAgent {
  server = new McpServer({
    name: "Game Writer MCP Server",
    version: "1.0.0",
  });

  async init() {
    const env = this.env as Env;

    this.server.tool(
      "writeGameStory",
      {
        prompt: z.string().describe("The story prompt or idea to develop"),
        storyId: z.string().describe("Unique identifier for this story"),
        genre: z.string().optional().describe("Genre of the game (fantasy, sci-fi, horror, etc.)"),
        length: z.enum(["short", "medium", "long"]).optional().describe("Desired story length")
      },
      async ({ prompt, storyId, genre = "fantasy", length = "medium" }) => {
        try {
          let storyLength;
          switch (length) {
            case "short":
              storyLength = "2-3 paragraphs";
              break;
            case "medium":
              storyLength = "4-6 paragraphs";
              break;
            case "long":
              storyLength = "7-10 paragraphs";
              break;
          }

          const story = `# ${genre.charAt(0).toUpperCase() + genre.slice(1)} Game Story

## "${prompt}"

*Generated Story (${length} length)*

In the realm of ${genre} storytelling, your adventure begins with a compelling narrative that draws players into an immersive world. The story unfolds through carefully crafted scenes that balance character development, world-building, and interactive gameplay elements.

**Chapter 1: The Beginning**
The protagonist finds themselves at the start of an epic journey, where choices matter and every decision shapes the narrative path ahead. The world around them is rich with detail, offering multiple avenues for exploration and discovery.

**Character Development**
As the story progresses, characters evolve based on player interactions and choices. Each dialogue option and action contributes to character growth, creating a personalized narrative experience that feels unique to each playthrough.

**World Building**
The ${genre} setting provides the perfect backdrop for adventure, with intricate lore, fascinating locations, and compelling mysteries waiting to be uncovered. Environmental storytelling adds depth to every scene.

${length === "long" ? `
**Rising Action**
The plot thickens as new challenges emerge, testing both the protagonist's resolve and the player's strategic thinking. Multiple storylines begin to interweave, creating a complex narrative tapestry.

**Character Relationships**
Relationships with NPCs deepen through meaningful interactions, creating emotional investment and adding weight to story decisions. Alliance and rivalry systems add strategic depth to social encounters.

**The Climax Approaches**
As the story builds toward its climax, past choices begin to have significant consequences, demonstrating the impact of player agency on the narrative outcome.
` : ""}

**Interactive Elements**
The story is designed with multiple branching paths, allowing players to influence the narrative direction through their choices and actions. This creates high replayability and personal investment in the story outcome.

**Conclusion**
This ${genre} tale serves as the foundation for an engaging game experience, providing rich narrative content that can be expanded through player interaction and choice-driven storytelling.

---
*Story ID: ${storyId}*
*Prompt: "${prompt}"*
*Genre: ${genre}*
*Length: ${length}*
*Generated: ${new Date().toLocaleString()}*`;

          const projectIdObj = env.GAME_WRITER_PROJECTS.idFromName("game-stories");
          const project = env.GAME_WRITER_PROJECTS.get(projectIdObj);
          
          await project.fetch(new Request("http://dummy/save-story", {
            method: "POST",
            body: JSON.stringify({
              storyId: storyId,
              prompt: prompt,
              story: story,
              genre: genre,
              length: length
            }),
            headers: { "Content-Type": "application/json" }
          }));

          return {
            content: [
              {
                type: "text",
                text: `✅ Game Story Created!\n\n${story}\n\n📝 Story ID: ${storyId}\n💾 Saved successfully and ready to serve to other LLMs`
              }
            ]
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Error creating game story: ${
                  error instanceof Error ? error.message : "Unknown error"
                }`
              }
            ]
          };
        }
      }
    );

    this.server.tool(
      "getGameStory",
      {
        storyId: z.string().describe("The ID of the story to retrieve")
      },
      async ({ storyId }) => {
        try {
          const projectIdObj = env.GAME_WRITER_PROJECTS.idFromName("game-stories");
          const project = env.GAME_WRITER_PROJECTS.get(projectIdObj);
          
          const response = await project.fetch(new Request("http://dummy/get-story", {
            method: "POST",
            body: JSON.stringify({ storyId }),
            headers: { "Content-Type": "application/json" }
          }));
          
          if (response.status === 404) {
            return {
              content: [
                {
                  type: "text",
                  text: `❌ Story not found with ID: ${storyId}`
                }
              ]
            };
          }

          const story = await response.json();

          return {
            content: [
              {
                type: "text",
                text: `📚 Retrieved Story: ${storyId}\n\n${story.story}\n\n📅 Created: ${new Date(story.timestamp).toLocaleString()}\n\n💡 Original Prompt: "${story.prompt}"\n🎭 Genre: ${story.genre}\n📏 Length: ${story.length}`
              }
            ]
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Error retrieving story: ${
                  error instanceof Error ? error.message : "Unknown error"
                }`
              }
            ]
          };
        }
      }
    );

    this.server.tool(
      "getAllGameStories",
      {

      },
      async () => {
        try {
          const projectIdObj = env.GAME_WRITER_PROJECTS.idFromName("game-stories");
          const project = env.GAME_WRITER_PROJECTS.get(projectIdObj);
          
          const response = await project.fetch(new Request("http://dummy/get-all-stories", {
            method: "GET",
            headers: { "Content-Type": "application/json" }
          }));
          
          const stories = await response.json();

          if (!stories || stories.length === 0) {
            return {
              content: [
                {
                  type: "text",
                  text: "📚 No stories found in the library."
                }
              ]
            };
          }

          let storyList = `📚 Game Story Library (${stories.length} stories)\n\n`;
          
          stories.forEach((story: GameStory, index: number) => {
            storyList += `${index + 1}. **${story.storyId}** (${story.genre}, ${story.length})\n`;
            storyList += `   📅 ${new Date(story.timestamp).toLocaleString()}\n`;
            storyList += `   💡 "${story.prompt}"\n\n`;
          });

          return {
            content: [
              {
                type: "text",
                text: storyList
              }
            ]
          };
        } catch (error) {
          return {
            content: [
              {
                type: "text",
                text: `❌ Error retrieving stories: ${
                  error instanceof Error ? error.message : "Unknown error"
                }`
              }
            ]
          };
        }
      }
    );
  }
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    if (url.pathname === "/sse" || url.pathname === "/sse/message") {
      return MyMCP.serveSSE("/sse").fetch(request, env, ctx);
    }

    if (url.pathname === "/mcp") {
      return MyMCP.serve("/mcp").fetch(request, env, ctx);
    }

    return new Response("Not found", { status: 404 });
  },
};