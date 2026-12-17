import logging
from typing import Any, Dict, Optional

from app.config import get_settings

logger = logging.getLogger("datapilot.llm")


class LLMService:
    """
    Configurable LangChain LLM integration.
    Reads API keys exclusively from backend environment variables.
    Falls back cleanly to clearly-labelled Demo Mode when no key is configured.
    """

    def __init__(self) -> None:
        self.settings = get_settings()

    def get_status(self, preferred_provider: Optional[str] = None, preferred_model: Optional[str] = None) -> Dict[str, Any]:
        has_openai = bool(self.settings.OPENAI_API_KEY.strip())
        has_gemini = bool(self.settings.GEMINI_API_KEY.strip())
        provider_pref = (preferred_provider or self.settings.LLM_PROVIDER or "auto").lower()

        active_provider = "none"
        if provider_pref == "openai" and has_openai:
            active_provider = "openai"
        elif provider_pref == "gemini" and has_gemini:
            active_provider = "gemini"
        elif provider_pref == "auto":
            if has_gemini:
                active_provider = "gemini"
            elif has_openai:
                active_provider = "openai"

        return {
            "mode": "live" if active_provider != "none" else "demo",
            "llm_provider": active_provider if active_provider != "none" else provider_pref,
            "llm_model": preferred_model or self.settings.LLM_MODEL or (
                "gemini-2.5-flash" if active_provider == "gemini" else "gpt-4o-mini"
            ),
            "openai_configured": has_openai,
            "gemini_configured": has_gemini,
        }

    def _build_chat_model(self, preferred_provider: Optional[str] = None, preferred_model: Optional[str] = None):
        status = self.get_status(preferred_provider, preferred_model)
        if status["mode"] != "live":
            return None, status

        try:
            if status["llm_provider"] == "openai":
                from langchain_openai import ChatOpenAI

                llm = ChatOpenAI(
                    model=status["llm_model"] or "gpt-4o-mini",
                    api_key=self.settings.OPENAI_API_KEY,
                    temperature=0.1,
                    timeout=25,
                )
                return llm, status

            if status["llm_provider"] == "gemini":
                from langchain_google_genai import ChatGoogleGenerativeAI

                llm = ChatGoogleGenerativeAI(
                    model=status["llm_model"] or "gemini-2.5-flash",
                    google_api_key=self.settings.GEMINI_API_KEY,
                    temperature=0.1,
                    timeout=25,
                )
                return llm, status
        except Exception as exc:
            logger.warning("Failed to initialize LangChain model, falling back to Demo Mode: %s", exc)

        status["mode"] = "demo"
        return None, status

    def invoke_text(
        self,
        system_prompt: str,
        user_prompt: str,
        preferred_provider: Optional[str] = None,
        preferred_model: Optional[str] = None,
    ) -> tuple[Optional[str], str]:
        """
        Invoke configured LangChain chat model.
        Returns (response_text_or_none, mode ['live'|'demo']).
        """
        llm, status = self._build_chat_model(preferred_provider, preferred_model)
        if llm is None:
            return None, "demo"

        try:
            from langchain_core.messages import HumanMessage, SystemMessage

            result = llm.invoke([
                SystemMessage(content=system_prompt),
                HumanMessage(content=user_prompt),
            ])
            content = result.content if isinstance(result.content, str) else str(result.content)
            return content.strip(), "live"
        except Exception as exc:
            logger.warning("LLM invocation error, falling back to Demo Mode: %s", exc)
            return None, "demo"


llm_service = LLMService()
