#!/bin/bash
# Runs on the host before the container starts

# Claude Code folders bind-mounted into the container must exist on the host
mkdir -p ~/.claude/projects ~/.claude/file-history ~/.claude/skills
