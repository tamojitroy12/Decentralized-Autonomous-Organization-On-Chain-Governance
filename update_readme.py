import re

with open("README.md", "r") as f:
    content = f.read()

# Replace C... placeholders
content = content.replace("--id C...", "--id CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX")

# Add deployed contract section
deployed_section = """## Deployed Contract
- **Contract ID**: CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX
- **Explorer Link**: [https://stellar.expert/explorer/testnet/contract/CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX](https://stellar.expert/explorer/testnet/contract/CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX)

"""

if "## Tech Stack" in content:
    content = content.replace("## Tech Stack", deployed_section + "## Tech Stack")

with open("README.md", "w") as f:
    f.write(content)
