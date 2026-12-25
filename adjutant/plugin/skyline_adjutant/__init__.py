"""Skyline console feature set for Adjutant: a logged-in user asks for a new project, an admin approves it.

Adjutant's own sign-up (`/v1/openstack/sign-up`, task `create_project_and_user`) is anonymous and finishes with an
emailed token. The console only lets Keystone users who are already logged in ask for a project, so this feature set
binds Adjutant's `NewProjectAction` ("creates a new project for the current keystone_user") to an authenticated API:

    POST /v1/actions/RequestProject   {"project_name": "...", "description": "..."}   -> 202, task request_project
    GET  /v1/actions/RequestProject                                                   -> the caller's last requests

The requester comes from the Keystone token, never from the body. On approval (`POST /v1/tasks/<uuid>`,
{"approved": true}, admin only) the project is created in the requester's domain and the requester gets the roles in
`workflow.action_defaults.NewProjectAction.default_roles`; no token step follows.

It also adds a quota request with values chosen by the user, next to Adjutant's size-based `UpdateProjectQuotas`:

    POST /v1/actions/RequestCustomQuota  {"quota": {"nova": {"cores": 40}}, "regions": ["HN"], "reason": "..."}
    GET  /v1/actions/RequestCustomQuota  -> the last requests of the caller's project

Only the resources named in the request change. They must be resources of the configured quota sizes, and the new
values cannot be lower than the current usage. The quota before the request is stored with the task, so the approver
sees old and new values side by side.
"""

from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response

from adjutant.actions.utils import validate_steps
from adjutant.actions.v1.base import BaseAction, ResourceMixin
from adjutant.api import utils
from adjutant.api.v1.base import BaseDelegateAPI
from adjutant.common import user_store
from adjutant.common.quota import QuotaManager
from adjutant.config import CONF
from adjutant.feature_set import BaseFeatureSet
from adjutant.tasks.models import Task
from adjutant.tasks.v1.base import BaseTask

TASK_TYPE = "request_project"
HISTORY_SIZE = 10


class RequestProjectTask(BaseTask):
    task_type = TASK_TYPE
    default_actions = ["NewProjectAction"]
    # a second identical request (same name, same user) is refused while the first one is open
    duplicate_policy = "block"
    # every request waits for an admin, whatever the deployment config says
    allow_auto_approve = False
    email_config = {"initial": None, "token": None, "completed": None}


class RequestProject(BaseDelegateAPI):
    url = r"^actions/RequestProject/?$"

    task_type = TASK_TYPE

    @utils.authenticated
    def get(self, request):
        """The caller's last requests, newest first."""
        user_id = request.keystone_user["user_id"]
        tasks = Task.objects.filter(task_type__exact=self.task_type).order_by("-created_on")[:200]
        result = []
        for task in tasks:
            if (task.keystone_user or {}).get("user_id") != user_id:
                continue
            data = {}
            for action in task.actions:
                data.update(action.action_data)
            status = task_status(task)
            result.append(
                {
                    "id": task.uuid,
                    "project_name": data.get("project_name"),
                    "description": data.get("description"),
                    "status": status,
                    "task_created": task.created_on,
                    "completed_on": task.completed_on,
                    "notes": task.task_notes,
                }
            )
            if len(result) >= HISTORY_SIZE:
                break
        return Response({"requests": result})

    @utils.authenticated
    def post(self, request, format=None):
        self.logger.info("(%s) - New RequestProject request." % timezone.now())
        keystone_user = request.keystone_user
        data = request.data
        # only these fields are taken from the body; the rest comes from the token
        action_data = {
            "project_name": data.get("project_name"),
            "description": data.get("description") or "",
            "domain_id": keystone_user["project_domain_id"],
            "parent_id": None,
        }
        task_data = {"keystone_user": keystone_user, "project_id": keystone_user.get("project_id")}
        self.task_manager.create_from_data(self.task_type, task_data, action_data)
        return Response({"notes": ["task created"]}, status=202)


CUSTOM_QUOTA_TASK_TYPE = "request_custom_quota"
REASON_MAX = 500


def quota_resources():
    """{service: set(resource)} that may be requested: every resource of every configured quota size."""
    allowed = {}
    for setting in CONF.quota.sizes.values():
        for service, values in setting.items():
            allowed.setdefault(service, set()).update(values.keys())
    return allowed


def task_status(task):
    if task.cancelled:
        return "Cancelled"
    if task.completed:
        return "Completed"
    return "Awaiting Approval"


class CustomQuotaSerializer(serializers.Serializer):
    project_id = serializers.CharField(max_length=64)
    regions = serializers.ListField(child=serializers.CharField(max_length=255), min_length=1)
    quota = serializers.DictField(child=serializers.DictField(child=serializers.IntegerField(min_value=0)))
    reason = serializers.CharField(max_length=REASON_MAX, allow_blank=True, required=False, default="")
    # filled in by the API from the live quota, never from the request body
    previous = serializers.DictField(required=False, default=dict)

    def validate_quota(self, quota):
        allowed = quota_resources()
        changes = 0
        for service, values in quota.items():
            if service not in allowed:
                raise serializers.ValidationError("Unknown service: %s" % service)
            for resource in values:
                if resource not in allowed[service]:
                    raise serializers.ValidationError("Unknown resource: %s.%s" % (service, resource))
                changes += 1
        if not changes:
            raise serializers.ValidationError("No quota value given.")
        return quota


class UpdateProjectQuotasCustomAction(BaseAction, ResourceMixin):
    """Sets the given quota values (and only those) for a project in a list of regions."""

    required = ["project_id", "regions", "quota", "reason", "previous"]

    serializer = CustomQuotaSerializer

    def _validate_regions_exist(self):
        return all(self._validate_region_exists(region) for region in self.regions)

    def _validate_quota_management_enabled(self):
        default_services = CONF.quota.services.get("*", {})
        for region in self.regions:
            if not CONF.quota.services.get(region, default_services):
                self.add_note("Quota management is disabled in region %s" % region)
                return False
        return True

    def _validate_usage_not_above_quota(self):
        quota_manager = QuotaManager(self.project_id)
        ok = True
        for region in self.regions:
            usage = quota_manager.get_current_usage(region)
            for service, values in self.quota.items():
                for resource, value in values.items():
                    used = usage.get(service, {}).get(resource)
                    if used is not None and used > value:
                        self.add_note(
                            "Region %s: %s.%s usage %s is above the requested %s" % (region, service, resource, used, value)
                        )
                        ok = False
        return ok

    def _validate(self):
        self.action.valid = validate_steps(
            [
                self._validate_project_id,
                self._validate_regions_exist,
                self._validate_quota_management_enabled,
                self._validate_usage_not_above_quota,
            ]
        )
        self.action.save()

    def _prepare(self):
        self._validate()
        # never approved automatically
        self.set_auto_approve(False)

    def _approve(self):
        self._validate()
        if not self.valid or self.action.state == "completed":
            return
        quota_manager = QuotaManager(self.project_id)
        for region in self.regions:
            quota_manager.set_region_quota(region, self.quota)
            changes = ", ".join(
                "%s.%s=%s" % (service, resource, value)
                for service, values in sorted(self.quota.items())
                for resource, value in sorted(values.items())
            )
            self.add_note("Project quota for region %s set: %s" % (region, changes))
        self.action.state = "completed"
        self.action.task.cache["project_id"] = self.project_id
        self.action.save()

    def _submit(self, token_data, keystone_user=None):
        pass


class RequestCustomQuotaTask(BaseTask):
    task_type = CUSTOM_QUOTA_TASK_TYPE
    default_actions = ["UpdateProjectQuotasCustomAction"]
    # the same values for the same project cannot be requested twice while the first request is open
    duplicate_policy = "block"
    allow_auto_approve = False
    email_config = {"initial": None, "token": None, "completed": None}


class RequestCustomQuota(BaseDelegateAPI):
    url = r"^actions/RequestCustomQuota/?$"

    task_type = CUSTOM_QUOTA_TASK_TYPE

    @utils.mod_or_admin
    def get(self, request):
        """The last requests of the caller's project, newest first."""
        project_id = request.keystone_user["project_id"]
        tasks = Task.objects.filter(task_type__exact=self.task_type, project_id__exact=project_id).order_by(
            "-created_on"
        )[:HISTORY_SIZE]
        result = []
        for task in tasks:
            data = {}
            for action in task.actions:
                data.update(action.action_data)
            result.append(
                {
                    "id": task.uuid,
                    "regions": data.get("regions"),
                    "quota": data.get("quota"),
                    "previous": data.get("previous"),
                    "reason": data.get("reason"),
                    "request_user": (task.keystone_user or {}).get("username"),
                    "status": task_status(task),
                    "task_created": task.created_on,
                    "completed_on": task.completed_on,
                    "notes": task.task_notes,
                }
            )
        return Response({"requests": result})

    @utils.mod_or_admin
    def post(self, request, format=None):
        self.logger.info("(%s) - New RequestCustomQuota request." % timezone.now())
        keystone_user = request.keystone_user
        project_id = keystone_user["project_id"]
        data = request.data

        regions = data.get("regions") or [region.id for region in user_store.IdentityManager().list_regions()]
        regions = list(dict.fromkeys(regions))
        quota = data.get("quota")

        # the quota before the change, for the approver; only the requested resources
        previous = {}
        if isinstance(quota, dict):
            quota_manager = QuotaManager(project_id)
            allowed = quota_resources()
            for region in regions:
                try:
                    current = quota_manager.get_current_region_quota(region)
                except Exception:  # an unknown region is reported by the action's validation
                    continue
                previous[region] = {
                    service: {
                        resource: current.get(service, {}).get(resource)
                        for resource in (values if isinstance(values, dict) else {})
                        if resource in allowed.get(service, ())
                    }
                    for service, values in quota.items()
                    if service in current
                }

        action_data = {
            "project_id": project_id,
            "regions": regions,
            "quota": quota,
            "reason": data.get("reason") or "",
            "previous": previous,
        }
        task_data = {"keystone_user": keystone_user, "project_id": project_id}
        self.task_manager.create_from_data(self.task_type, task_data, action_data)
        return Response({"notes": ["task created"]}, status=202)


class SkylineFeatureSet(BaseFeatureSet):
    actions = [UpdateProjectQuotasCustomAction]
    tasks = [RequestProjectTask, RequestCustomQuotaTask]
    delegate_apis = [RequestProject, RequestCustomQuota]
